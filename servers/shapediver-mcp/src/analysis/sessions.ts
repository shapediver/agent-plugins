// Session analytics summaries. IP addresses are never read or returned.

import { isoFromSd } from "../time.ts";
import { summarize } from "./stats.ts";

type Rec = Record<string, unknown>;

const TOP = 10;

function top(counter: Map<string, number>): Array<{ value: string; sessions: number }> {
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP)
    .map(([value, sessions]) => ({ value, sessions }));
}

function bump(counter: Map<string, number>, key: string | null): void {
  if (key === null || key === "") return;
  counter.set(key, (counter.get(key) ?? 0) + 1);
}

/** Origin and path of a URL, without query string, fragment or user info (they can hold personal data). */
export function stripUrl(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return url.protocol;
    return `${url.origin}${url.pathname}`.slice(0, 200);
  } catch {
    return value.split(/[?#]/)[0]?.slice(0, 200) ?? null;
  }
}

function header(headers: Rec | undefined, name: string): unknown {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key === undefined ? undefined : headers[key];
}

function numberOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function summarizeSessions(sessions: readonly Rec[]): Rec {
  const perDay = new Map<string, number>();
  const status = new Map<string, number>();
  const origins = new Map<string, number>();
  const sdOrigins = new Map<string, number>();
  const referrers = new Map<string, number>();
  const durations: number[] = [];
  const totals = { billableCount: 0, interactionsCount: 0, exportsCount: 0, combinedCount: 0 };
  let withoutStatistics = 0;
  let withoutRequest = 0;

  for (const s of sessions) {
    const opened = isoFromSd(String(s["openedAt"] ?? ""));
    bump(perDay, opened ? opened.slice(0, 10) : "unknown");
    bump(status, typeof s["status"] === "string" ? s["status"] : "unknown");
    const stats = s["statistics"] as Rec | undefined;
    if (stats && typeof stats === "object") {
      for (const k of Object.keys(totals) as Array<keyof typeof totals>) totals[k] += numberOf(stats[k]) ?? 0;
      const d = numberOf(stats["duration"]);
      if (d !== undefined) durations.push(d);
    } else {
      withoutStatistics++;
    }
    // Only headers are read from the request block; request.ip is never touched.
    const request = s["request"] as Rec | undefined;
    const headers = request && typeof request === "object" ? (request["headers"] as Rec | undefined) : undefined;
    if (!headers) {
      withoutRequest++;
      continue;
    }
    bump(origins, stripUrl(header(headers, "origin")));
    bump(sdOrigins, stripUrl(header(headers, "x-shapediver-origin")));
    bump(referrers, stripUrl(header(headers, "referer")));
  }

  return {
    sessions: sessions.length,
    per_day: Object.fromEntries([...perDay.entries()].sort()),
    status: Object.fromEntries(status),
    statistics_totals: totals,
    duration: summarize(durations),
    not_finalized_without_statistics: withoutStatistics,
    without_request_block: withoutRequest,
    top_origins: top(origins),
    top_shapediver_origins: top(sdOrigins),
    top_referrers: top(referrers),
    notes: [
      "Sessions are counted by their open time. `statistics` is missing until a session is finalized.",
      "Sessions without a request block are typically server-side (backend ticket) sessions.",
      "For App Builder embeds `origin` is the App Builder host; `x-shapediver-origin` and `referer` name the actual site.",
      "IP addresses are not returned.",
    ],
  };
}
