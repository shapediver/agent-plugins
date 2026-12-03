// Account and model tools, explained by the `shapediver-models` act skill.

import { z } from "zod";
import type { PlatformRecord } from "../platform.ts";
import { scopesOf } from "../platform.ts";
import { capList, text } from "../results.ts";
import { computeOutputs, findExport, mapParameters, runExport, summarizeInterface } from "../session.ts";
import { isoFromUnixSeconds, parseTime } from "../time.ts";
import {
  backendFor,
  DATA_NOTE,
  defineTool,
  LOCAL_TARGET_ENABLED,
  modelRef,
  READ_ONLY,
  target,
  unixSeconds,
  withLocalSession,
  withOnlineSession,
  withPlatform,
} from "./common.ts";
import type { AnyToolDef } from "./common.ts";

const SKILL = "Open the shapediver-models skill before the first call: it has the rules for credits, batches and links, and explains the results.";
const CREDITS_ONLINE = "Each call may consume ShapeDiver credits of the model owner's account";
const CREDIT_GATE =
  "Run single calls the user asked for without a credit notice. Before a batch (a sweep or range, all variants, more than five calls for one request), tell the user the count and the credit impact and wait for an explicit yes.";
const creditsText = (local: boolean): string =>
  local
    ? `${CREDITS_ONLINE} (online target). ${CREDIT_GATE} The local target consumes no credits.`
    : `${CREDITS_ONLINE}. ${CREDIT_GATE}`;

/** The optional `target` input, present only while the local target is enabled. */
const targetInput = (local: boolean): { target?: typeof target } => (local ? { target } : {});

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : {};
}

function modelSummary(m: PlatformRecord): Rec {
  const bs = rec(m["backend_system"]);
  return {
    id: m["id"],
    slug: m["slug"],
    title: text(m["title"]),
    status: m["status"],
    created_at: isoFromUnixSeconds(m["created_at"]),
    updated_at: isoFromUnixSeconds(m["updated_at"]),
    backend_system: Object.keys(bs).length > 0 ? { alias: bs["alias"], model_view_url: bs["model_view_url"] } : null,
  };
}

/** Web base for links: the public site for the production platform, else the platform origin. */
function webBase(platformOrigin: string): string {
  return platformOrigin === "https://app.shapediver.com" ? "https://www.shapediver.com" : platformOrigin;
}

const ownerFilterNote = "Lists only models of the signed-in user and of the user's organization.";

export const whoami = defineTool({
  name: "whoami",
  title: "ShapeDiver account",
  description:
    "Shows whether the ShapeDiver account is connected and, if so, the account (id, username, email), plan, organization, and the access token's scopes and expiry. Never asks for or shows keys. " +
    "The shapediver-setup skill explains the result and how to connect.",
  input: {},
  annotations: READ_ONLY,
  run: (ctx) =>
    withPlatform(ctx, async (platform) => {
      const { claims, expiresAt } = await platform.session();
      const me = await platform.me();
      const p = me.profile ?? {};
      const org = rec(p["organization"]);
      return {
        data: {
          connected: true,
          platform: platform.origin,
          account: {
            id: me.id,
            username: p["username"] ?? null,
            email: p["email"] ?? null,
            organization: Object.keys(org).length > 0 ? { id: org["id"], name: text(org["name"]) } : null,
            organization_role: p["organization_role"] ?? null,
          },
          plan: me.profile ? { subscription_name: p["subscription_name"] ?? null, subscription_status: p["subscription_status"] ?? null } : null,
          profile_note: me.profileError ? `Profile not readable (needs the users-read scope): ${me.profileError}` : undefined,
          token: {
            scopes: scopesOf(claims),
            expires_at: new Date(expiresAt).toISOString(),
            note: "This is the expiry of the current session token; the access key's own expiry is shown in the dashboard's access key list.",
          },
        },
      };
    }),
});

export const listModels = defineTool({
  name: "list_models",
  title: "List models",
  description: `Searches the user's ShapeDiver model library. Newest first. Returns id, slug, title, status, creation time and backend system per model, and next_offset for the next page. ${ownerFilterNote} ${SKILL} ${DATA_NOTE}`,
  input: {
    query: z.string().trim().min(1).max(100).optional().describe("Text in the title or slug"),
    status: z.enum(["start", "waiting", "confirmed", "done", "pending", "denied", "error_upload", "error"]).optional(),
    created_after: z.string().trim().max(40).optional().describe("YYYY-MM-DD or ISO date-time (UTC)"),
    created_before: z.string().trim().max(40).optional().describe("YYYY-MM-DD or ISO date-time (UTC), exclusive"),
    limit: z.number().int().min(1).max(50).optional().describe("Page size, default 20"),
    offset: z.string().max(500).optional().describe("next_offset of the previous page"),
  },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const me = await platform.me();
      const filters: Rec =
        me.organizationId !== null ? { "user_id[=]|organization_id[=]": [me.id, me.organizationId] } : { "user_id[=]": me.id };
      if (args.query) {
        const like = `%${args.query.replace(/[%_]/g, "")}%`;
        filters["title[%]|slug[%]"] = [like, like];
      }
      if (args.status) filters["status[=]"] = args.status;
      if (args.created_after) filters["created_at[>=]"] = unixSeconds(parseTime(args.created_after));
      if (args.created_before) filters["created_at[<]"] = unixSeconds(parseTime(args.created_before));
      const body: Rec = { filters, sorters: { created_at: "desc" }, embed: ["backend_system"], limit: args.limit ?? 20, strict_limit: true };
      if (args.offset) body["offset"] = args.offset;
      const page = await platform.queryPage("/api/v1/models/query", body);
      return { data: { models: page.result.map(modelSummary), next_offset: page.nextOffset } };
    }),
});

export const getModel = defineTool({
  name: "get_model",
  title: "Get model",
  description: `Details of one of the user's models: identity, status, check result (stat, msg, blocking reasons), backend system, settings, usage statistics (statistic), compute limits (settings.compute) and embedding settings. ${SKILL} ${DATA_NOTE}`,
  input: { model: modelRef },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const m = await platform.ownModel(args.model);
      const bp = rec(m["backend_properties"]);
      const data: Rec = {
        ...modelSummary(m),
        guid: m["guid"],
        description: text(m["description"]),
        visibility: m["visibility"],
        prev_id: m["prev_id"] ?? null,
        has_successor: m["has_successor"] ?? null,
        tags: Array.isArray(m["tags"]) ? (m["tags"] as Rec[]).map((t) => text(t["name"], 100)) : [],
        check: { stat: bp["stat"] ?? null, msg: text(bp["msg"], 1000), blocking_reasons: m["blocking_reasons"] ?? null },
        settings: m["settings"] ?? null,
        embedding: {
          require_token: m["require_token"] ?? null,
          backend_access: m["backend_access"] ?? null,
          allow_direct_embedding: m["allow_direct_embedding"] ?? null,
          use_global_accessdomains: m["use_global_accessdomains"] ?? null,
          accessdomains: Array.isArray(m["accessdomains"]) ? (m["accessdomains"] as Rec[]).map((d) => d["name"]) : [],
          global_accessdomains: Array.isArray(m["global_accessdomains"]) ? (m["global_accessdomains"] as Rec[]).map((d) => d["name"]) : [],
        },
      };
      // Usage statistics and compute limits come from the Geometry Backend.
      try {
        const { client, guids } = await backendFor(ctx, platform, [String(m["id"])], ["group.analytics"]);
        const gb = await client.call("GET", `/api/v2/model/${encodeURIComponent(guids[0] ?? String(m["guid"]))}`);
        const setting = rec(gb["setting"]);
        data["statistic"] = gb["statistic"] ?? null;
        data["compute_limits"] = setting["compute"] ?? null;
        if (gb["statistic"] === undefined || setting["compute"] === undefined) {
          data["backend_note"] = "The Geometry Backend did not return statistic or settings.compute for this token.";
        }
      } catch (error) {
        data["backend_note"] = `Usage statistics and compute limits unavailable: ${error instanceof Error ? error.message : String(error)}`;
      }
      return { data };
    }),
});

const parameterValues = z
  .record(z.string().max(200), z.union([z.string().max(100_000), z.number(), z.boolean()]))
  .describe("Parameter values keyed by parameter id or name; omitted parameters keep their defaults");

/**
 * The three tools that can run on a locally served document. `local` is the
 * `LOCAL_TARGET_ENABLED` switch (off in M1, D21): while it is false their input
 * has no `target` and no description mentions local compute. The server always
 * calls this with the switch; tests call it with `true` to test the local code.
 */
export function buildInterfaceTools(local: boolean): readonly AnyToolDef[] {
  const getModelInterface = defineTool({
    name: "get_model_interface",
    title: "Get model interface",
    description: `Parameters (id, name, type, range, choices, default), outputs and exports of a model, read from the model's definitions on the Geometry Backend; opens no session and consumes no credits. ${SKILL} ${DATA_NOTE}`,
    input: { model: modelRef, ...targetInput(local) },
    annotations: READ_ONLY,
    run: (ctx, args) => {
      if (local && args.target === "local") return withLocalSession(ctx, args.model, async (s, doc) => ({ document: doc, ...summarizeInterface(s.response) }));
      return withPlatform(ctx, async (platform) => {
        const m = await platform.ownModel(args.model);
        const { client, guids } = await backendFor(ctx, platform, [String(m["id"])], ["group.view"]);
        const guid = guids[0] ?? String(m["guid"] ?? "");
        // The model's definitions answer without a session (checked 2026-12-03 against a session's
        // answer: identical parameters, outputs and exports with a group.view token). Sessions cost
        // credits and load the Geometry Backend, so only compute and export open one (D24).
        const gb = await client.call("GET", `/api/v2/model/${encodeURIComponent(guid)}`);
        if (gb["parameters"] === undefined || gb["outputs"] === undefined) {
          return {
            isError: true,
            data: { error: { kind: "api", message: "The Geometry Backend returned no parameter or output definitions for this model and key. The key needs view access to the model (scope models-read)." } },
          };
        }
        return { data: { model: modelSummary(m), ...summarizeInterface(gb) } };
      });
    },
  });

  const compute = defineTool({
    name: "compute",
    title: "Compute model",
    description: `Runs one of the user's models with the given parameter values and returns output summaries (status, sizes, bounding boxes, small data values, download links), never raw geometry. ${creditsText(local)} ${SKILL} ${DATA_NOTE}`,
    input: { model: modelRef, parameters: parameterValues, ...targetInput(local) },
    annotations: READ_ONLY,
    run: (ctx, args) => {
      const timing = { sleep: ctx.sleep, now: ctx.now };
      if (local && args.target === "local") {
        return withLocalSession(ctx, args.model, async (s, doc) => ({
          document: doc,
          credits: "none (local compute)",
          ...(await computeOutputs(s, mapParameters(s.response, args.parameters), timing)),
        }));
      }
      return withPlatform(ctx, async (platform) => ({
        data: await withOnlineSession(ctx, platform, args.model, ["group.view"], async (s, m) => ({
          model: modelSummary(m),
          credits: "This output request cost one credit, also when the result came from the cache; if the model computed for 10 seconds or longer, each full 10 seconds added one. get_credit_usage shows the account's actual usage.",
          ...(await computeOutputs(s, mapParameters(s.response, args.parameters), timing)),
        })),
      }));
    },
  });

  const exportTool = defineTool({
    name: "export",
    title: "Export model",
    description: `Runs an export of one of the user's models (by export id or name) with the given parameter values and returns the export's status and download links. ${creditsText(local)} ${SKILL} ${DATA_NOTE}`,
    input: { model: modelRef, export: z.string().trim().min(1).max(200).describe("Export id or name"), parameters: parameterValues, ...targetInput(local) },
    annotations: READ_ONLY,
    run: (ctx, args) => {
      const timing = { sleep: ctx.sleep, now: ctx.now };
      if (local && args.target === "local") {
        return withLocalSession(ctx, args.model, async (s, doc) => ({
          document: doc,
          credits: "none (local compute)",
          ...(await runExport(s, findExport(s.response, args.export), mapParameters(s.response, args.parameters), timing)),
        }));
      }
      return withPlatform(ctx, async (platform) => ({
        data: await withOnlineSession(ctx, platform, args.model, ["group.view", "group.export"], async (s, m) => ({
          model: modelSummary(m),
          credits: "This export request cost one credit, also when the result came from the cache; if the model computed for 10 seconds or longer, each full 10 seconds added one. get_credit_usage shows the account's actual usage.",
          ...(await runExport(s, findExport(s.response, args.export), mapParameters(s.response, args.parameters), timing)),
        })),
      }));
    },
  });
  return [getModelInterface, compute, exportTool];
}

export const listSavedStates = defineTool({
  name: "list_saved_states",
  title: "List saved states",
  description: `Saved states (named parameter sets) of one of the user's models. ${SKILL} ${DATA_NOTE}`,
  input: { model: modelRef },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const m = await platform.ownModel(args.model);
      const { items, complete } = await platform.queryAll("/api/v1/saved_states/query", { filters: { "model_id[=]": m["id"] }, limit: 50 }, 100);
      const states = items.map((s) => ({
        id: s["id"],
        name: text(s["name"], 200),
        description: text(s["description"]),
        visibility: s["visibility"],
        created_at: isoFromUnixSeconds(s["created_at"]),
        parameters: s["parameters"] !== undefined ? text(s["parameters"], 1000) : undefined,
      }));
      return { data: { model: modelSummary(m), saved_states: capList(states, 100), complete } };
    }),
});

export const getEmbedLinks = defineTool({
  name: "get_embed_links",
  title: "Get embed links",
  description: `App Builder link, iframe snippet, model page and model view URL of one of the user's models, with the settings that decide whether embedding works. No tickets or tokens are returned. ${SKILL}`,
  input: { model: modelRef },
  annotations: READ_ONLY,
  run: (ctx, args) =>
    withPlatform(ctx, async (platform) => {
      const m = await platform.ownModel(args.model);
      const slug = encodeURIComponent(String(m["slug"] ?? ""));
      const web = webBase(platform.origin);
      const appBuilder = `${web}/app/builder/v1/main/latest/?slug=${slug}`;
      return {
        data: {
          model: modelSummary(m),
          app_builder_url: appBuilder,
          iframe_snippet: `<iframe width="100%" height="480" src="${appBuilder}" referrerpolicy="origin" allowfullscreen allow="clipboard-write" style="overflow: hidden; border-width: 0;"></iframe>`,
          model_page_url: `${web}/app/m/${slug}`,
          model_view_url: rec(m["backend_system"])["model_view_url"] ?? null,
          embedding: {
            visibility: m["visibility"],
            allow_direct_embedding: m["allow_direct_embedding"] ?? null,
            require_token: m["require_token"] ?? null,
            backend_access: m["backend_access"] ?? null,
            accessdomains: Array.isArray(m["accessdomains"]) ? (m["accessdomains"] as Rec[]).map((d) => d["name"]) : [],
            global_accessdomains: Array.isArray(m["global_accessdomains"]) ? (m["global_accessdomains"] as Rec[]).map((d) => d["name"]) : [],
          },
          note: "Iframe and App Builder embedding need an embedding domain and the model's iframe setting; the shapediver-appbuilder-iframe skill explains both.",
        },
      };
    }),
});

export const MODEL_TOOLS: readonly AnyToolDef[] = [
  whoami,
  listModels,
  getModel,
  ...buildInterfaceTools(LOCAL_TARGET_ENABLED),
  listSavedStates,
  getEmbedLinks,
];
