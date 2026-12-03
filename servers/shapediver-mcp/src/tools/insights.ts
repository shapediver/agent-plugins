// Analysis tools, explained by the `shapediver-model-insights` act skill. They
// reach the Geometry Backend with short-lived `group.analytics` tokens, page
// automatically, retry failed pages with smaller pages, and call only the
// read-only allowlist in egress.ts.

import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { summarizeSessions } from "../analysis/sessions.ts";
import { analyzeRecords, toLogRecord } from "../analysis/stats.ts";
import type { LogRecord } from "../analysis/stats.ts";
import type { BackendRecord } from "../backend.ts";
import { LIMITS } from "../config.ts";
import type { ServerContext } from "../context.ts";
import type { PlatformClient, PlatformRecord } from "../platform.ts";
import { capList, text, ToolInputError } from "../results.ts";
import { creditTimestamp, isoFromUnixSeconds, parsePeriod, parseTime } from "../time.ts";
import type { Period } from "../time.ts";
import { backendFor, DATA_NOTE, day, defineTool, modelRef, READ_ONLY, unixSeconds, withPlatform } from "./common.ts";
import type { AnyToolDef } from "./common.ts";

const SKILL = "Open the shapediver-model-insights skill before the first call: it says what to ask first, how to read the fields and how to report.";
const PERIOD_NOTE = "Times are UTC; a plain day YYYY-MM-DD as `to` includes that whole day.";

type Rec = Record<string, unknown>;

const periodInput = {
  from: day.describe("First day YYYY-MM-DD or ISO date-time (UTC)"),
  to: day.describe("Last day YYYY-MM-DD (inclusive) or ISO date-time (exclusive), UTC"),
};

function rec(value: unknown): Rec {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : {};
}

function identity(m: PlatformRecord): Rec {
  return { id: m["id"], slug: m["slug"], title: text(m["title"]), guid: m["guid"] };
}

// ---------------------------------------------------------------------------
// get_computation_stats

const typeInput = z.enum(["computation", "export", "load", "*"]).optional().describe("Record type; default * (all, needed to explain waits by loads)");
const statusInput = z.enum(["success", "timeout", "other", "*"]).optional().describe("Record status; default *");

/** Groups models by backend system so one analytics token covers each group. */
async function analyticsClients(ctx: ServerContext, platform: PlatformClient, models: readonly PlatformRecord[]) {
  const groups = new Map<string, PlatformRecord[]>();
  for (const m of models) {
    const url = String(rec(m["backend_system"])["model_view_url"] ?? "");
    groups.set(url, [...(groups.get(url) ?? []), m]);
  }
  const out = new Map<string, Awaited<ReturnType<typeof backendFor>>>();
  for (const [, group] of groups) {
    const backend = await backendFor(ctx, platform, group.map((m) => String(m["id"])), ["group.analytics"]);
    for (const m of group) out.set(String(m["id"]), backend);
  }
  return out;
}

export const getComputationStats = defineTool({
  name: "get_computation_stats",
  title: "Computation statistics",
  description:
    "Summarizes the computation log of one or more of the user's models for a period: counts (computations, exports, loads, failed, excluded), " +
    "percentiles p01…p99 with min/avg/max per phase (time_solver, time_solver_collect, time_storage, time_processing, time_wait, time_completion, size_assets) and for model loads (time_model_open, time_model_prepare), " +
    "slowest components, failures by reason, waits over 5 s explained by a load of the same model, counts per day and per UTC hour, excluded bad records and coverage. " +
    `Times in ms, sizes in bytes. ${PERIOD_NOTE} ${SKILL} ${DATA_NOTE}`,
  input: {
    models: z.array(modelRef).min(1).max(LIMITS.maxModels),
    ...periodInput,
    type: typeInput,
    status: statusInput,
  },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const period = parsePeriod(args.from, args.to);
      const models = await Promise.all([...new Set(args.models)].map((m) => platform.ownModel(m)));
      const clients = await analyticsClients(ctx, platform, models);
      const results: Rec[] = [];
      for (const m of models) {
        const { client } = clients.get(String(m["id"])) as Awaited<ReturnType<typeof backendFor>>;
        const records: LogRecord[] = [];
        const read = await client.computations(
          String(m["guid"]),
          period,
          { type: args.type ?? "*", status: args.status ?? "*" },
          LIMITS.maxLogRecords,
          (page) => {
            for (const raw of page) {
              const r = toLogRecord(raw);
              if (r) records.push(r);
            }
          },
        );
        const analysis = analyzeRecords(records);
        const notes: string[] = [];
        const first = (analysis["coverage"] as Rec)["first_iso"];
        if (typeof first === "string" && Date.parse(first) - period.from.getTime() > 86_400_000) {
          notes.push("The first record is more than a day after the period start: the model may have been uploaded then, its slug moved to a new upload, or the log retention (about two months) cut older records.");
        }
        if (!read.complete) notes.push(`Stopped after ${LIMITS.maxLogRecords} records; use a shorter period or export_computation_log for the full log.`);
        if ((args.type ?? "*") !== "*" && args.type !== "load") notes.push("Loads were not requested, so waits cannot be matched to model loads.");
        results.push({ model: identity(m), records_read: read.read, complete: read.complete, dropped_outside_period: read.dropped_outside_period, ...analysis, notes });
      }
      return {
        data: {
          period: { from: period.from.toISOString(), to: period.to.toISOString() },
          filters: { type: args.type ?? "*", status: args.status ?? "*" },
          models: results,
          method:
            "Percentiles use linear interpolation between ranks (same as the C# stats tool). Records with time_wait > 1e9 (a timestamp, a known logging bug) or negative times are excluded and listed. Records outside the period are dropped (the log returns older records when paging). A wait counts as explained by a load when it ended within 3 s of a load of the same model finishing.",
        },
      };
    }),
});

// ---------------------------------------------------------------------------
// export_computation_log

/** True when `child` equals `parent` or lies below it. */
function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Resolves and checks the output path: absolute or relative to the working
 * directory, inside the user's home or the working directory (after resolving
 * symlinks of the parent folder), not an existing file.
 */
export async function checkExportPath(ctx: ServerContext, path: string): Promise<string> {
  const target = resolve(ctx.cwd, path);
  let parent: string;
  try {
    parent = await realpath(dirname(target));
  } catch {
    throw new ToolInputError("the folder of `path` does not exist");
  }
  const roots = await Promise.all([ctx.home, ctx.cwd].map((r) => realpath(r).catch(() => resolve(r))));
  const resolved = resolve(parent, basename(target));
  if (!roots.some((root) => isInside(root, resolved))) {
    throw new ToolInputError("`path` must be inside the user's home folder or the current working directory");
  }
  const existing = await lstat(resolved).catch(() => null);
  if (existing) throw new ToolInputError("`path` already exists; choose a new file name (existing files are never overwritten)");
  return resolved;
}

/**
 * Fields of a computation log record that the export keeps (the documented record fields in
 * shapediver-geometry-backend/references/analytics.md). Anything else is dropped, and every
 * kept value passes the field-aware redactor, so a credential in `params` or `msg` never
 * reaches the file (review X04).
 */
export const LOG_RECORD_FIELDS: ReadonlySet<string> = new Set([
  "id",
  "compute_request_id",
  "timestamp_str",
  "timestamp",
  "timestamp_req",
  "timestamp_req_iso",
  "timestamp_resp",
  "timestamp_fin",
  "exports",
  "outputs",
  "params",
  "status",
  "msg",
  "limit",
  "credits",
  "sessionId",
  "chargeUserId",
  "chargeOrgId",
  "stats",
]);

/** One record as written to the export file: allowlisted fields, redacted. */
export function sanitizeLogRecord(record: BackendRecord, redactor: ServerContext["redactor"]): { record: Record<string, unknown>; dropped: string[] } {
  const kept: Record<string, unknown> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (LOG_RECORD_FIELDS.has(key)) kept[key] = value;
    else dropped.push(key);
  }
  return { record: redactor.redactDeep(kept), dropped };
}

export const exportComputationLog = defineTool({
  name: "export_computation_log",
  title: "Export computation log",
  description:
    "Writes the computation log records (documented fields, credentials redacted) of one of the user's models for a period to a new local JSON Lines file for deeper analysis (logs can be hundreds of MB). " +
    "Only after the user approved the file write: set confirm to true. The path must be inside the user's home folder or the working directory; existing files are never overwritten. " +
    `${PERIOD_NOTE} ${SKILL}`,
  input: {
    model: modelRef,
    ...periodInput,
    path: z.string().trim().min(1).max(1000).describe("New file to write, e.g. ~/shapediver/model-log.jsonl"),
    confirm: z.literal(true).describe("Must be true: the user approved writing the file"),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const period = parsePeriod(args.from, args.to);
      const requested = args.path.startsWith("~/") ? resolve(ctx.home, args.path.slice(2)) : args.path;
      const path = await checkExportPath(ctx, requested);
      const m = await platform.ownModel(args.model);
      const { client } = await backendFor(ctx, platform, [String(m["id"])], ["group.analytics"]);
      // O_EXCL: fail instead of following a file or link created in the meantime.
      const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
      let bytes = 0;
      let first: string | null = null;
      let last: string | null = null;
      const droppedFields = new Set<string>();
      try {
        const read = await client.computations(String(m["guid"]), period, { type: "*", status: "*" }, Number.MAX_SAFE_INTEGER, async (page: BackendRecord[]) => {
          const chunk =
            page
              .map((r) => {
                const clean = sanitizeLogRecord(r, ctx.redactor);
                for (const f of clean.dropped) droppedFields.add(f);
                return JSON.stringify(clean.record);
              })
              .join("\n") + "\n";
          bytes += Buffer.byteLength(chunk);
          await file.write(chunk);
          for (const r of page) {
            const ts = String(r["timestamp_str"] ?? r["timestamp"] ?? "");
            if (first === null || ts < first) first = ts;
            if (last === null || ts > last) last = ts;
          }
        });
        return {
          data: {
            model: identity(m),
            path,
            records: read.read,
            bytes,
            format:
              "JSON Lines, one computation log record per line with the documented record fields only; credentials in any field are replaced by [redacted]; 17-digit timestamps are kept as strings",
            dropped_fields: [...droppedFields].sort().slice(0, 50),
            coverage: { first, last },
            dropped_outside_period: read.dropped_outside_period,
          },
        };
      } finally {
        await file.close();
      }
    }),
});

// ---------------------------------------------------------------------------
// get_session_analytics

export const getSessionAnalytics = defineTool({
  name: "get_session_analytics",
  title: "Session analytics",
  description:
    "Sessions of one of the user's models for a period, by open time: sessions per day, status, billable/interaction/export counts, durations, top origins and referrers (query strings removed). Never returns IP addresses. " +
    `${PERIOD_NOTE} ${SKILL} ${DATA_NOTE}`,
  input: { model: modelRef, ...periodInput },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const period = parsePeriod(args.from, args.to);
      const m = await platform.ownModel(args.model);
      const { client } = await backendFor(ctx, platform, [String(m["id"])], ["group.analytics"]);
      const { items, complete } = await client.sessions(String(m["guid"]), period, LIMITS.maxSessions);
      return {
        data: {
          model: identity(m),
          period: { from: period.from.toISOString(), to: period.to.toISOString() },
          complete,
          ...summarizeSessions(items),
        },
      };
    }),
});

// ---------------------------------------------------------------------------
// get_credit_usage

const MAX_CREDIT_ROWS = 400;

function creditPeriod(period: Period, granularity: "hour" | "day" | "month"): { from: string; to: string } {
  return { from: creditTimestamp(period.from, granularity), to: creditTimestamp(new Date(period.to.getTime() - 1), granularity) };
}

/** The API's `isCompilationDone`: false while the period is still being aggregated; null when absent. */
function aggregationDone(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

const STILL_AGGREGATING_NOTE =
  "Some periods are still being aggregated (`aggregation_done` false): their figures may still change. Say so when you report them.";

async function perModelCredits(
  ctx: ServerContext,
  platform: PlatformClient,
  models: readonly PlatformRecord[],
  bounds: { from: string; to: string },
): Promise<Rec> {
  const clients = await analyticsClients(ctx, platform, models);
  const byGuid = new Map(models.map((m) => [String(m["guid"]), m]));
  const rows: Rec[] = [];
  const seen = new Set<unknown>();
  for (const m of models) {
    const backend = clients.get(String(m["id"]));
    if (!backend || seen.has(backend)) continue;
    seen.add(backend);
    const guids = models.filter((x) => clients.get(String(x["id"])) === backend).map((x) => String(x["guid"]));
    const res = await backend.client.call("PUT", "/api/v2/analytics/credit-metrics", undefined, {
      parameters: [{ id: { modelIds: guids }, timestamp_from: bounds.from, timestamp_to: bounds.to }],
    });
    const metrics = rec(res["analytics"])["creditMetrics"];
    for (const item of Array.isArray(metrics) ? (metrics as Rec[]) : []) {
      const model = byGuid.get(String(item["modelId"]));
      const limited = rec(item["limited"]);
      const dflt = rec(item["default"]);
      rows.push({
        model: model ? { id: model["id"], slug: model["slug"] } : { guid: item["modelId"] },
        timestamp: item["timestamp"],
        limited: {
          sessions: rec(limited["sessions"]),
          computations: { count: rec(limited["computations"])["count"], credits: rec(limited["computations"])["credits"] },
          exports: rec(limited["exports"]),
        },
        default: {
          computations: { count: rec(dflt["computations"])["count"], credits: rec(dflt["computations"])["credits"] },
          exports: rec(dflt["exports"]),
          outputs: rec(dflt["outputs"]),
        },
        ar: rec(item["ar"]),
        loading: rec(item["loading"]),
        aggregation_done: aggregationDone(item["isCompilationDone"]),
      });
    }
  }
  return {
    rows: capList(rows, MAX_CREDIT_ROWS),
    note: "Per-model metrics come from the Geometry Backend with the API's field names; their sub-totals are not summed into a single figure. Whether ordinary keys may read them is to verify.",
  };
}

export const getCreditUsage = defineTool({
  name: "get_credit_usage",
  title: "Credit usage",
  description:
    "Credit usage of the user or the user's organization by hour, day or month, and optionally per model. The billable figure per row is `credits` (matches the dashboard's total, excludes model loading credits). " +
    `${PERIOD_NOTE} ${SKILL}`,
  input: {
    scope: z.enum(["user", "organization"]),
    organization_id: z.string().trim().min(1).max(100).optional().describe("Default: the user's organization"),
    granularity: z.enum(["hour", "day", "month"]),
    ...periodInput,
    per_model: z.boolean().optional().describe("Also break usage down per model (up to 10 models)"),
    models: z.array(modelRef).max(LIMITS.maxModels).optional().describe("Models for per_model; default: the 10 most recent of the account"),
  },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const period = parsePeriod(args.from, args.to);
      const me = await platform.me();
      const bounds = creditPeriod(period, args.granularity);
      let filters: Rec;
      let path: string;
      if (args.scope === "user") {
        filters = { user_id: me.id };
        path = "/api/v1/user_credit_metrics/query";
      } else {
        const orgId = args.organization_id ?? me.organizationId;
        if (!orgId) throw new ToolInputError("the user belongs to no organization; pass organization_id or use scope user");
        if (me.organizationId !== null && orgId !== me.organizationId) {
          throw new ToolInputError("organization_id must be the user's own organization");
        }
        filters = { organization_id: orgId };
        path = "/api/v1/organization_credit_metrics/query";
      }
      // Filter on the timestamp strings: timestamp_date filters make the server fail with 500.
      // To verify with a real key: the `[>=]`/`[<=]` operators on `timestamp` (taken from the internal toolkit's notes).
      Object.assign(filters, { timestamp_type: args.granularity, "timestamp[>=]": bounds.from, "timestamp[<=]": bounds.to });
      const { items, complete } = await platform.queryAll(path, { filters, limit: 100 }, 5000);
      const rows = items
        .map((r) => ({
          timestamp: r["timestamp"],
          timestamp_type: r["timestamp_type"],
          backend_system: rec(r["backend_system"])["alias"] ?? r["backend_system_id"] ?? null,
          credits: typeof r["credits"] === "number" ? r["credits"] : null,
          loading_credits: rec(rec(r["data"])["loading"])["credits"] ?? null,
          aggregation_done: aggregationDone(rec(r["data"])["isCompilationDone"]),
        }))
        .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
      const total = rows.reduce((s, r) => s + (r.credits ?? 0), 0);
      const stillAggregating = rows.some((r) => r.aggregation_done === false);
      const data: Rec = {
        scope: args.scope,
        granularity: args.granularity,
        period: { from: bounds.from, to: bounds.to },
        total_credits: total,
        rows: capList(rows, MAX_CREDIT_ROWS),
        complete,
        still_aggregating: stillAggregating,
        notes: [
          "`credits` per row is the billable figure; `loading_credits` (model loading) is not part of it.",
          ...(stillAggregating ? [STILL_AGGREGATING_NOTE] : []),
        ],
      };
      if (args.per_model) {
        let models: PlatformRecord[];
        if (args.models && args.models.length > 0) {
          models = await Promise.all([...new Set(args.models)].map((m) => platform.ownModel(m)));
        } else {
          const ownerFilter =
            args.scope === "organization" ? { "organization_id[=]": filters["organization_id"] } : { "user_id[=]": me.id };
          const page = await platform.queryPage("/api/v1/models/query", { filters: ownerFilter, embed: ["backend_system"], limit: LIMITS.maxModels, strict_limit: true });
          models = page.result;
        }
        data["per_model"] = models.length === 0 ? { rows: [], note: "No models found." } : await perModelCredits(ctx, platform, models, bounds);
        const perModelRows = rec(rec(data["per_model"])["rows"])["items"];
        if (!stillAggregating && Array.isArray(perModelRows) && perModelRows.some((r) => rec(r)["aggregation_done"] === false)) {
          data["still_aggregating"] = true;
          (data["notes"] as string[]).push(STILL_AGGREGATING_NOTE);
        }
        data["per_model_models"] = models.map(identity);
      }
      return { data };
    }),
});

// ---------------------------------------------------------------------------
// list_notifications

const DEFAULT_NOTIFICATION_TYPES = [
  "computation-failed",
  "export-failed",
  "credit-limit-warning",
  "credit-limit-error",
  "model-confirmed",
  "model-denied",
  "script-confirmed",
  "script-denied",
] as const;

const NOTIFICATION_TYPES = [
  ...DEFAULT_NOTIFICATION_TYPES,
  "model-transfer-request",
  "model-shared",
  "model-unshared",
  "saved-state-shared",
  "saved-state-unshared",
  "saved-state-created",
  "saved-state-deleted",
  "organization-invitation",
  "plugin-update",
] as const;

export const listNotifications = defineTool({
  name: "list_notifications",
  title: "List notifications",
  description:
    "Recent notifications of the user's account, newest first: failed computations and exports, credit-limit warnings and model check results by default. " +
    `${SKILL} ${DATA_NOTE}`,
  input: {
    types: z.array(z.enum(NOTIFICATION_TYPES)).min(1).max(NOTIFICATION_TYPES.length).optional(),
    since: z.string().trim().max(40).optional().describe("YYYY-MM-DD or ISO date-time (UTC)"),
    unread_only: z.boolean().optional(),
  },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const filters: Rec = { "type[,]": args.types ?? [...DEFAULT_NOTIFICATION_TYPES] };
      if (args.unread_only) filters["read[=]"] = false;
      const since = args.since ? unixSeconds(parseTime(args.since)) : null;
      const { items, complete } = await platform.queryAll("/api/v1/notifications/query", { filters, limit: 50 }, 200);
      const list = items
        .filter((n) => since === null || (typeof n["created_at"] === "number" && n["created_at"] >= since))
        .sort((a, b) => Number(b["created_at"] ?? 0) - Number(a["created_at"] ?? 0))
        .map((n) => {
          const model = rec(n["model"]);
          return {
            id: n["id"],
            type: n["type"],
            class: n["class"],
            level: n["level"],
            created_at: isoFromUnixSeconds(n["created_at"]),
            read: n["read"],
            description: text(n["description"]),
            model: Object.keys(model).length > 0 ? { id: model["id"], slug: model["slug"], title: text(model["title"], 200) } : null,
            href: typeof n["href"] === "string" ? text(n["href"], 300) : null,
          };
        });
      return { data: { notifications: capList(list, 50), complete } };
    }),
});

export const INSIGHT_TOOLS: readonly AnyToolDef[] = [getCreditUsage, getComputationStats, exportComputationLog, getSessionAnalytics, listNotifications];
