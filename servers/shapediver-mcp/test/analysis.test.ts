import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stripUrl, summarizeSessions } from "../src/analysis/sessions.ts";
import { analyzeRecords, badRecordReasons, percentile, summarize, toLogRecord } from "../src/analysis/stats.ts";
import type { LogRecord } from "../src/analysis/stats.ts";
import { BackendClient } from "../src/backend.ts";
import { policyFor } from "../src/egress.ts";
import { HttpClient } from "../src/http.ts";
import { Redactor } from "../src/redact.ts";
import { parsePeriod } from "../src/time.ts";
import { sd } from "./fixtures.ts";
import { BACKEND, MockFetch, PLATFORM } from "./helpers.ts";

function client(mock: MockFetch): BackendClient {
  const http = new HttpClient(mock.fetch, policyFor(PLATFORM), new Redactor(), async () => undefined);
  return new BackendClient(http, BACKEND, "backend", { token: "t", origin: BACKEND });
}

function comp(iso: string, stats: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: `c-${iso}`, compute_request_id: `r-${iso}`, timestamp: sd(iso), status: "success", exports: {}, stats, ...extra };
}

function load(iso: string, stats: Record<string, unknown>, finIso?: string): Record<string, unknown> {
  return { id: `l-${iso}`, compute_request_id: `l-${iso}`, timestamp: sd(iso), status: "success", stats, ...(finIso ? { timestamp_fin: sd(finIso) } : {}) };
}

describe("percentiles", () => {
  it("interpolates like the C# tool", () => {
    const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    assert.equal(percentile(v, 0.5), 5.5);
    assert.equal(percentile(v, 0.9), 9.1);
    assert.ok(Math.abs((percentile(v, 0.99) as number) - 9.91) < 1e-9);
    assert.equal(percentile(v, 0.01), 1.09);
    assert.equal(percentile([7], 0.5), 7);
    assert.equal(percentile([], 0.5), null);
    assert.equal(percentile([1, 3], 1), 3);
  });

  it("summarizes with min/avg/max, p01…p99 and a small-sample flag", () => {
    const s = summarize([3, 1, 2]);
    assert.ok(s);
    assert.equal(s.n, 3);
    assert.equal(s.min, 1);
    assert.equal(s.max, 3);
    assert.equal(s.avg, 2);
    assert.equal(s["p50"], 2);
    assert.equal(s["p01"], 1.02);
    assert.equal(s.small_sample, true);
    assert.equal(summarize([]), null);
  });
});

describe("log records", () => {
  it("classifies loads, exports and computations", () => {
    assert.equal(toLogRecord(load("2026-10-01T10:00:00Z", { time_model_open: 100 }))?.kind, "load");
    assert.equal(toLogRecord(comp("2026-10-01T10:00:00Z", {}, { exports: { e1: "v1" } }))?.kind, "export");
    assert.equal(toLogRecord(comp("2026-10-01T10:00:00Z", {}))?.kind, "computation");
    assert.equal(toLogRecord({ id: "x", timestamp: "nope" }), null);
  });

  it("derives request time from time_wait and prefers timestamp_str", () => {
    const r = toLogRecord(comp("2026-10-01T10:00:10Z", { time_wait: 4000 }, { timestamp: 1, timestamp_str: sd("2026-10-01T10:00:10.250Z") })) as LogRecord;
    assert.equal(new Date(r.startMs).toISOString(), "2026-10-01T10:00:10.250Z");
    assert.equal(new Date(r.reqMs).toISOString(), "2026-10-01T10:00:06.250Z");
  });

  it("flags known logging bugs", () => {
    const bad = toLogRecord(comp("2026-10-01T10:00:00Z", { time_wait: 1_790_000_000_000, time_solver: -5 })) as LogRecord;
    assert.deepEqual(badRecordReasons(bad), ["time_wait holds a timestamp", "negative time_solver"]);
    const okLoad = toLogRecord(load("2026-10-01T10:00:00Z", { time_wait: -1 })) as LogRecord;
    assert.deepEqual(badRecordReasons(okLoad), []);
  });
});

describe("analyzeRecords", () => {
  const raw = [
    // A load that starts 0.3 s before the derived request time (request at session open).
    load("2026-10-01T10:00:00.000Z", { time_model_open: 2000, time_model_prepare: 1000, time_completion: 8000 }, "2026-10-01T10:00:08.000Z"),
    comp("2026-10-01T10:00:09.000Z", { time_wait: 8700, time_solver: 900, cpu_time_solver: 300, time_processing: 1000, time_completion: 9700, size_assets: 1000,
      model: { components: { computed: [{ instance: "i1", name: "Python", nick_name: "py", time: 600 }, { instance: "i2", name: "Mesh", time: 100 }] } } }),
    comp("2026-10-01T11:30:00.000Z", { time_wait: 10, time_solver: 400, cpu_time_solver: 380, time_processing: 500, time_completion: 510, size_assets: 2000,
      model: { components: { computed: [{ instance: "i1", name: "Python", nick_name: "py", time: 300 }] } } }),
    comp("2026-10-02T09:00:00.000Z", { time_wait: 20, time_solver: 100, time_processing: 150, time_completion: 170 }, { exports: { e: "v" } }),
    comp("2026-10-02T09:05:00.000Z", { time_wait: 1_790_000_000_000, time_solver: 100 }),
    { ...comp("2026-10-02T09:10:00.000Z", { time_wait: 5 }), status: "timeout", msg: "Computation timed out" },
  ];
  const result = analyzeRecords(raw.map((r) => toLogRecord(r) as LogRecord));

  it("counts records by type and status", () => {
    assert.deepEqual(result["counts"], { computations: 3, exports: 1, loads: 1, failed: 1, excluded: 1 });
  });

  it("matches waits to loads without requiring load start ≥ request time", () => {
    const waits = result["waits"] as Record<string, unknown>;
    assert.equal(waits["over_5s"], 1);
    assert.equal(waits["explained_by_load_of_same_model"], 1);
    const sample = (waits["explained_samples"] as Array<Record<string, number>>)[0];
    assert.ok(sample);
    assert.ok(Math.abs((sample["load_started_after_s"] as number) + 0.3) < 1e-9);
    assert.deepEqual(waits["explained_split"], { request_at_session_open: 1, parameter_change_during_running_load: 0, request_held_before_load_started: 0 });
  });

  it("computes phase statistics without excluded records", () => {
    const stats = result["computation_stats"] as Record<string, Record<string, number>>;
    assert.equal(stats["time_solver"]?.["n"], 3);
    assert.equal(stats["time_solver"]?.["max"], 900);
    assert.equal((result["load_stats"] as Record<string, Record<string, number>>)["time_model_open"]?.["p50"], 2000);
    assert.equal((result["excluded_records"] as { total: number }).total, 1);
  });

  it("ranks slowest components and notes the top-10 limit", () => {
    const comps = result["slowest_components"] as { note: string; items: Array<Record<string, unknown>> };
    assert.match(comps.note, /10 slowest/);
    assert.equal(comps.items[0]?.["name"], "Python");
    assert.equal(comps.items[0]?.["count"], 2);
    assert.equal(comps.items[0]?.["avg_ms"], 450);
  });

  it("counts per day, per UTC hour and failures by reason", () => {
    const perDay = result["per_day"] as Record<string, Record<string, number>>;
    assert.deepEqual(perDay["computations"], { "2026-10-01": 2, "2026-10-02": 1 });
    assert.deepEqual(perDay["loads"], { "2026-10-01": 1 });
    assert.deepEqual((result["per_hour_utc"] as Record<string, Record<string, number>>)["computations"], { "10": 1, "11": 1, "09": 2 });
    assert.deepEqual((result["failures"] as Record<string, unknown>)["by_reason"], { "computation:timeout": 1 });
    assert.equal((result["coverage"] as Record<string, string>)["first"], sd("2026-10-01T10:00:00.000Z"));
  });
});

describe("backend paging", () => {
  const period = parsePeriod("2026-10-01", "2026-10-02");

  it("follows next_offset, halves the page after HTTP 500 and filters by timestamp", async () => {
    const limits: string[] = [];
    let calls = 0;
    const mock = new MockFetch().on("GET", /\/computations$/, (_c, url) => {
      calls++;
      limits.push(url.searchParams.get("limit") ?? "");
      if (calls === 1) return { status: 500, body: { error: "SdDatabaseErrorGeneric" } };
      if (!url.searchParams.get("offset")) {
        return { text: `{"computations":[${JSON.stringify(comp("2026-09-30T23:59:59Z", {}))},${JSON.stringify(comp("2026-10-01T01:00:00Z", {}))}],"pagination":{"next_offset":"n1"}}` };
      }
      return { body: { computations: [comp("2026-10-03T01:00:00Z", {}), comp("2026-10-01T05:00:00Z", {})], pagination: {} } };
    });
    const got: string[] = [];
    const res = await client(mock).computations("g1", period, { type: "*", status: "*" }, 100, (rs) => {
      for (const r of rs) got.push(String(r["timestamp"]));
    });
    assert.deepEqual(limits, ["100", "50", "50"]);
    assert.deepEqual(got, [sd("2026-10-01T01:00:00Z"), sd("2026-10-01T05:00:00Z")]);
    assert.deepEqual(res, { read: 2, complete: true, dropped_outside_period: 2 });
    const first = mock.calls[0] as { url: string };
    const q = new URL(first.url).searchParams;
    assert.equal(q.get("timestamp_from"), "20261001000000000");
    assert.equal(q.get("timestamp_to"), "20261002235959999");
    assert.equal(q.get("strict_limit"), "true");
  });

  it("stops at maxRecords and reports an incomplete read", async () => {
    const mock = new MockFetch().on("GET", /\/computations$/, {
      body: { computations: [comp("2026-10-01T01:00:00Z", {}), comp("2026-10-01T02:00:00Z", {})], pagination: { next_offset: "more" } },
    });
    const res = await client(mock).computations("g1", period, { type: "*", status: "*" }, 1, () => undefined);
    assert.equal(res.complete, false);
    assert.equal(res.read, 1);
  });

  it("gives up after the page size reaches 5", async () => {
    const mock = new MockFetch().on("GET", /\/sessions$/, { status: 500, body: { error: "SdDatabaseErrorGeneric" } });
    await assert.rejects(client(mock).sessions("g1", period, 10), /HTTP 500/);
    assert.deepEqual(
      mock.calls.map((c) => new URL(c.url).searchParams.get("limit")),
      ["100", "50", "25", "12", "6", "5"],
    );
  });
});

describe("session analytics", () => {
  it("summarizes sessions and never returns IP addresses", () => {
    const sessions = [
      { id: "1", status: "finalized", openedAt: sd("2026-10-01T10:00:00Z"), statistics: { billableCount: 2, interactionsCount: 5, exportsCount: 1, combinedCount: 3, duration: 600 },
        request: { ip: "203.0.113.7", headers: { Origin: "https://appbuilder.shapediver.com", "x-shapediver-origin": "https://shop.example.org/p?id=9", referer: "https://shop.example.org/p?email=a@b.c#x" } } },
      { id: "2", status: "open", openedAt: sd("2026-10-02T10:00:00Z") },
    ];
    const out = summarizeSessions(sessions);
    const json = JSON.stringify(out);
    assert.ok(!json.includes("203.0.113.7"));
    assert.ok(!json.includes("email="));
    assert.equal(out["sessions"], 2);
    assert.deepEqual(out["per_day"], { "2026-10-01": 1, "2026-10-02": 1 });
    assert.deepEqual(out["statistics_totals"], { billableCount: 2, interactionsCount: 5, exportsCount: 1, combinedCount: 3 });
    assert.deepEqual(out["top_referrers"], [{ value: "https://shop.example.org/p", sessions: 1 }]);
    assert.deepEqual(out["top_origins"], [{ value: "https://appbuilder.shapediver.com/", sessions: 1 }]);
    assert.equal(out["not_finalized_without_statistics"], 1);
    assert.equal(out["without_request_block"], 1);
  });

  it("strips query strings and user info from URLs", () => {
    assert.equal(stripUrl("https://u:p@example.org/a?b=c#d"), "https://example.org/a");
    assert.equal(stripUrl(""), null);
  });
});
