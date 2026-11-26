// Computation log summaries, ported from the analysis script of the internal
// stats skill (`sd_stats_analyze.py`). Same percentile interpolation, record
// classification, cleaning rules and load-to-wait matching.

import { sdTimestampToMs } from "../time.ts";

export const PERCENTILES = [0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99] as const;
export const COMPUTATION_METRICS = [
  "time_solver",
  "time_solver_collect",
  "time_storage",
  "time_processing",
  "time_wait",
  "time_completion",
  "size_assets",
] as const;
export const LOAD_METRICS = ["time_model_open", "time_model_prepare", "time_completion"] as const;

/** Percentiles from fewer values than this are not meaningful. */
export const SMALL_SAMPLE = 20;

/** Same interpolation as the C# tool's CalculatePercentile (and the Python script). */
export function percentile(sorted: readonly number[], p: number): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  if (n === 1) return sorted[0] as number;
  const i = p * (n - 1) + 1;
  const lo = Math.floor(i);
  if (lo >= n) return sorted[n - 1] as number;
  const a = sorted[lo - 1] as number;
  const b = sorted[lo] as number;
  return a + (i - lo) * (b - a);
}

export type Summary = { n: number; min: number; avg: number; max: number; small_sample: boolean } & Record<string, number | boolean>;

export function summarize(values: readonly number[]): Summary | null {
  const v = [...values].sort((a, b) => a - b);
  if (v.length === 0) return null;
  const out: Summary = {
    n: v.length,
    min: v[0] as number,
    avg: v.reduce((s, x) => s + x, 0) / v.length,
    max: v[v.length - 1] as number,
    small_sample: v.length < SMALL_SAMPLE,
  };
  for (const p of PERCENTILES) out[`p${String(Math.round(p * 100)).padStart(2, "0")}`] = percentile(v, p) as number;
  return out;
}

// ---------------------------------------------------------------------------
// Records

export type Kind = "computation" | "export" | "load";

export interface Component {
  readonly instance: string;
  readonly name: string | null;
  readonly nickname: string | null;
  readonly time: number;
}

/** The parts of a log record the analysis needs. */
export interface LogRecord {
  readonly kind: Kind;
  /** 17-digit timestamp (start of processing). */
  readonly ts: string;
  readonly startMs: number;
  /** Request time: start − time_wait (loads: start). */
  readonly reqMs: number;
  readonly finMs: number;
  readonly status: string;
  readonly msg: string | null;
  readonly stats: Readonly<Record<string, number>>;
  readonly components: readonly Component[];
}

function num(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return undefined;
}

/** Turns a raw computation log record into a LogRecord, or null when it has no usable timestamp. */
export function toLogRecord(raw: Record<string, unknown>): LogRecord | null {
  const ts = typeof raw["timestamp_str"] === "string" && /^\d{17}$/.test(raw["timestamp_str"]) ? raw["timestamp_str"] : String(raw["timestamp"] ?? "");
  const startMs = sdTimestampToMs(ts);
  if (Number.isNaN(startMs)) return null;
  const rawStats = (raw["stats"] ?? {}) as Record<string, unknown>;
  const stats: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawStats)) {
    const n = num(v);
    if (n !== undefined) stats[k] = n;
  }
  const load = raw["id"] !== undefined && raw["id"] === raw["compute_request_id"];
  const exportsField = raw["exports"];
  const hasExports = exportsField !== null && typeof exportsField === "object" && Object.keys(exportsField).length > 0;
  const kind: Kind = load ? "load" : hasExports ? "export" : "computation";
  const reqMs = load ? startMs : startMs - Math.max(0, stats["time_wait"] ?? 0);
  const finTs = raw["timestamp_fin"];
  const finParsed = finTs !== undefined && finTs !== null ? sdTimestampToMs(String(finTs)) : Number.NaN;
  // Loads carry time_completion rather than time_processing; use it when there is no timestamp_fin.
  const duration = stats["time_processing"] ?? (load ? stats["time_completion"] : undefined) ?? 0;
  const finMs = Number.isNaN(finParsed) ? startMs + Math.max(0, duration) : finParsed;
  const model = (rawStats["model"] ?? {}) as Record<string, unknown>;
  const computed = ((model["components"] ?? {}) as Record<string, unknown>)["computed"];
  const components: Component[] = Array.isArray(computed)
    ? computed.flatMap((c: Record<string, unknown>) => {
        const time = num(c["time"]);
        if (typeof c["instance"] !== "string" || time === undefined) return [];
        const nick = c["nick_name"] ?? c["nickname"];
        return [{ instance: c["instance"], name: typeof c["name"] === "string" ? c["name"] : null, nickname: typeof nick === "string" ? nick : null, time }];
      })
    : [];
  const status = typeof raw["status"] === "string" ? raw["status"] : "success";
  const msg = typeof raw["msg"] === "string" && raw["msg"] !== "" ? raw["msg"] : null;
  return { kind, ts, startMs, reqMs, finMs, status, msg, stats, components };
}

/** Reasons to exclude a record (known logging bugs), empty when the record is clean. */
export function badRecordReasons(r: LogRecord): string[] {
  const reasons: string[] = [];
  if (r.kind !== "load" && (r.stats["time_wait"] ?? 0) > 1e9) reasons.push("time_wait holds a timestamp");
  for (const m of ["time_processing", "time_completion", "time_solver"]) {
    if ((r.stats[m] ?? 0) < 0) reasons.push(`negative ${m}`);
  }
  return reasons;
}

// ---------------------------------------------------------------------------
// Analysis of one model

export interface LoadEndedWait {
  readonly ts: string;
  readonly wait_s: number;
  /** Load start minus request time; about −0.5…0 s: request at session open. */
  readonly load_started_after_s: number;
}

const MAX_LISTED = 20;

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    const k = key(item);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

function median(values: readonly number[]): number | null {
  return values.length === 0 ? null : percentile([...values].sort((a, b) => a - b), 0.5);
}

export function analyzeRecords(records: readonly LogRecord[]): Record<string, unknown> {
  const success = records.filter((r) => r.status === "success");
  const comps = success.filter((r) => r.kind !== "load");
  const loads = success.filter((r) => r.kind === "load");
  const failed = records.filter((r) => r.status !== "success");

  const excluded = [...comps, ...loads].map((r) => ({ r, reasons: badRecordReasons(r) })).filter((x) => x.reasons.length > 0);
  const bad = new Set(excluded.map((x) => x.r));
  const compsClean = comps.filter((r) => !bad.has(r));
  const loadsClean = loads.filter((r) => !bad.has(r));

  const statsOf = (rs: readonly LogRecord[], metrics: readonly string[]): Record<string, Summary | null> =>
    Object.fromEntries(metrics.map((m) => [m, summarize(rs.flatMap((r) => (r.stats[m] !== undefined ? [r.stats[m] as number] : [])))]));

  // Slowest components. The log keeps only the 10 slowest components per computation.
  const byInstance = new Map<string, { name: string | null; nickname: string | null; times: number[] }>();
  for (const r of compsClean) {
    for (const c of r.components) {
      const entry = byInstance.get(c.instance) ?? { name: c.name, nickname: c.nickname, times: [] };
      entry.times.push(c.time);
      byInstance.set(c.instance, entry);
    }
  }
  const totalSolver = compsClean.reduce((s, r) => s + (r.stats["time_solver"] ?? 0), 0) || 1;
  const components = [...byInstance.entries()]
    .map(([instance, e]) => {
      const sum = e.times.reduce((s, x) => s + x, 0);
      return { instance, name: e.name, nickname: e.nickname, count: e.times.length, avg_ms: sum / e.times.length, max_ms: Math.max(...e.times), share_of_solver: sum / totalSolver, _sum: sum };
    })
    .sort((a, b) => b._sum - a._sum)
    .slice(0, 10)
    .map(({ _sum, ...rest }) => rest);

  // Waits that end right after a load of the same model finished. Never require
  // load start ≥ request time: loads are logged 0.2–0.4 s before the derived request time.
  const waits = compsClean.filter((r) => (r.stats["time_wait"] ?? 0) > 5000);
  const loadEnded: LoadEndedWait[] = [];
  for (const w of waits) {
    const l = loads.find((load) => load.startMs <= w.startMs && Math.abs(w.startMs - load.finMs) <= 3000);
    if (l) loadEnded.push({ ts: w.ts, wait_s: (w.stats["time_wait"] ?? 0) / 1000, load_started_after_s: (l.startMs - w.reqMs) / 1000 });
  }
  const split = {
    request_at_session_open: loadEnded.filter((x) => x.load_started_after_s >= -0.5 && x.load_started_after_s <= 0.5).length,
    parameter_change_during_running_load: loadEnded.filter((x) => x.load_started_after_s < -0.5).length,
    request_held_before_load_started: loadEnded.filter((x) => x.load_started_after_s > 0.5).length,
  };

  // CPU vs wall clock of the solver: low after long waits is usually the cold first computation after a load.
  const ratio = (pred: (r: LogRecord) => boolean): number[] =>
    compsClean
      .filter((r) => (r.stats["time_solver"] ?? 0) > 200 && r.stats["cpu_time_solver"] !== undefined && pred(r))
      .map((r) => (r.stats["cpu_time_solver"] as number) / (r.stats["time_solver"] as number));
  const ratiosAfterWait = ratio((r) => (r.stats["time_wait"] ?? 0) > 20000);
  const ratiosNoWait = ratio((r) => (r.stats["time_wait"] ?? 0) < 100);

  const failuresByReason = countBy(failed, (r) => `${r.kind}:${r.status}`);
  const failedMessages = countBy(failed.filter((r) => r.msg !== null), (r) => (r.msg as string).slice(0, 200));

  const sorted = [...records].sort((a, b) => a.startMs - b.startMs);
  const hour = (r: LogRecord): string => r.ts.slice(8, 10);

  return {
    counts: {
      computations: comps.filter((r) => r.kind === "computation").length,
      exports: comps.filter((r) => r.kind === "export").length,
      loads: loads.length,
      failed: failed.length,
      excluded: excluded.length,
    },
    coverage: {
      first: sorted[0]?.ts ?? null,
      last: sorted[sorted.length - 1]?.ts ?? null,
      first_iso: sorted[0] ? new Date(sorted[0].startMs).toISOString() : null,
      last_iso: sorted.length > 0 ? new Date((sorted[sorted.length - 1] as LogRecord).startMs).toISOString() : null,
    },
    computation_stats: statsOf(compsClean, COMPUTATION_METRICS),
    load_stats: statsOf(loadsClean, LOAD_METRICS),
    slowest_components: {
      note: "Only the 10 slowest components per computation are logged, so counts and shares are partial.",
      items: components,
    },
    failures: {
      by_reason: failuresByReason,
      top_messages: Object.entries(failedMessages)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([msg, count]) => ({ msg, count })),
    },
    waits: {
      over_5s: waits.length,
      minutes_over_5s: waits.reduce((s, r) => s + (r.stats["time_wait"] ?? 0), 0) / 60000,
      explained_by_load_of_same_model: loadEnded.length,
      explained_split: split,
      explained_samples: loadEnded.slice(0, MAX_LISTED),
      longest: [...compsClean]
        .sort((a, b) => (b.stats["time_wait"] ?? 0) - (a.stats["time_wait"] ?? 0))
        .slice(0, 5)
        .map((r) => ({ ts: r.ts, wait_s: (r.stats["time_wait"] ?? 0) / 1000, processing_ms: r.stats["time_processing"] ?? null })),
    },
    cpu_ratio_solver: {
      after_wait_over_20s: median(ratiosAfterWait),
      without_wait: median(ratiosNoWait),
      n: [ratiosAfterWait.length, ratiosNoWait.length],
    },
    per_day: {
      computations: countBy(comps.filter((r) => r.kind === "computation"), (r) => day(r.startMs)),
      exports: countBy(comps.filter((r) => r.kind === "export"), (r) => day(r.startMs)),
      loads: countBy(loads, (r) => day(r.startMs)),
      failed: countBy(failed, (r) => day(r.startMs)),
    },
    per_hour_utc: {
      computations: countBy(comps, hour),
      waits_over_20s: countBy(compsClean.filter((r) => (r.stats["time_wait"] ?? 0) > 20000), hour),
    },
    excluded_records: {
      total: excluded.length,
      items: excluded.slice(0, MAX_LISTED).map(({ r, reasons }) => ({ ts: r.ts, kind: r.kind, reasons })),
    },
  };
}
