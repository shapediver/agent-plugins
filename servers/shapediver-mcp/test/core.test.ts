import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAbsent, readCredentials } from "../src/credentials.ts";
import { ALLOWED_TOKEN_SCOPES, assertAllowedEndpoint, assertAllowedUrl, EgressError, policyFor } from "../src/egress.ts";
import { ServerContext } from "../src/context.ts";
import { ApiError, HttpClient, parseJsonKeepingLongInts } from "../src/http.ts";
import { KeyedQueue } from "../src/local/queue.ts";
import { Redactor } from "../src/redact.ts";
import { limitDeep, toCallToolResult } from "../src/results.ts";
import { creditTimestamp, parsePeriod, parseTime, sdTimestampToMs, toSdTimestamp } from "../src/time.ts";
import { BACKEND, fakeJwt, MockFetch, PLATFORM } from "./helpers.ts";

describe("credentials", () => {
  it("treats empty and ${...} placeholders as absent", () => {
    assert.equal(isAbsent(undefined), true);
    assert.equal(isAbsent(""), true);
    assert.equal(isAbsent("   "), true);
    assert.equal(isAbsent("${SHAPEDIVER_ACCESS_KEY_ID}"), true);
    assert.equal(isAbsent("${user_config.access_key_secret}"), true);
    assert.equal(isAbsent("prefix-${X}"), true);
    assert.equal(isAbsent("abc123"), false);
  });

  it("needs both key id and secret and defaults the platform URL", () => {
    assert.equal(readCredentials({ SHAPEDIVER_ACCESS_KEY_ID: "id-1" }).credentials, null);
    assert.equal(readCredentials({ SHAPEDIVER_ACCESS_KEY_ID: "${A}", SHAPEDIVER_ACCESS_KEY_SECRET: "s" }).credentials, null);
    const state = readCredentials({ SHAPEDIVER_ACCESS_KEY_ID: " id-1 ", SHAPEDIVER_ACCESS_KEY_SECRET: "sec", SHAPEDIVER_PLATFORM_URL: "${X}" });
    assert.deepEqual(state.credentials, { keyId: "id-1", keySecret: "sec" });
    assert.equal(state.platformUrl, "https://app.shapediver.com");
    assert.equal(readCredentials({ SHAPEDIVER_PLATFORM_URL: "https://staging.shapediver.com/" }).platformUrl, "https://staging.shapediver.com");
  });
});

describe("redaction", () => {
  it("removes registered secrets, bearer tokens, JWTs, secret fields and ticket paths", () => {
    const r = new Redactor();
    r.add("supersecretvalue");
    r.add("abc"); // too short to register
    const jwt = fakeJwt({ sub: "x" });
    const text = [
      "key supersecretvalue here",
      `Authorization: Bearer ${jwt}`,
      `token ${jwt}`,
      '{"access_token":"tok-1234567","password":"pw-1234567","ticket":"tkt-123456"}',
      "POST /api/v2/ticket/abcdef0123456789?x=1",
      "abc stays",
    ].join("\n");
    const out = r.redact(text);
    assert.ok(!out.includes("supersecretvalue"));
    assert.ok(!out.includes(jwt));
    assert.ok(!out.includes("tok-1234567"));
    assert.ok(!out.includes("pw-1234567"));
    assert.ok(!out.includes("tkt-123456"));
    assert.ok(!out.includes("abcdef0123456789"));
    assert.ok(out.includes("abc stays"));
    assert.match(out, /\/api\/v2\/ticket\/\[redacted\]/);
  });

  it("does not treat a path ending in token as a secret field", () => {
    const r = new Redactor();
    assert.equal(r.redact("HTTP 0 for POST /oauth/token: request timed out"), "HTTP 0 for POST /oauth/token: request timed out");
    assert.match(r.redact(`{"token": "abc123"} token=abc123`), /^\{"token": "\[redacted\]"\} token="\[redacted\]"$/);
  });

  it("redacts deep values and keys", () => {
    const r = new Redactor();
    r.add("secret-xyz-1");
    assert.deepEqual(r.redactDeep({ a: ["secret-xyz-1"], "secret-xyz-1": 1 }), { a: ["[redacted]"], "[redacted]": 1 });
  });

  it("redacts tool results as a last line of defence", () => {
    const r = new Redactor();
    r.add("leaked-token-value");
    const result = toCallToolResult({ data: { msg: "got leaked-token-value" } }, r);
    assert.ok(!JSON.stringify(result).includes("leaked-token-value"));
  });
});

describe("result limits", () => {
  it("cuts long strings and arrays and reports the paths", () => {
    const { value, cut } = limitDeep({ s: "x".repeat(5000), a: Array.from({ length: 300 }, (_, i) => i) });
    const v = value as { s: string; a: number[] };
    assert.ok(v.s.length < 2100 && v.s.includes("[truncated"));
    assert.equal(v.a.length, 200);
    assert.deepEqual(cut, ["$.s", "$.a[200:300]"]);
  });
});

describe("egress guard", () => {
  const policy = policyFor(PLATFORM);

  it("allows only https ShapeDiver hosts and the platform origin", () => {
    assert.equal(assertAllowedUrl(policy, "platform", `${PLATFORM}/oauth/token`).origin, PLATFORM);
    assert.equal(assertAllowedUrl(policy, "backend", `${BACKEND}/api/v2/model/x`).origin, BACKEND);
    for (const bad of [
      "http://sdr8euc1.eu-central-1.shapediver.com/api",
      "https://evil.example.com/api",
      "https://shapediver.com.evil.example/api",
      "https://evilshapediver.com/api",
      "https://user:pw@sdr8euc1.eu-central-1.shapediver.com/api",
      "https://sdr8euc1.eu-central-1.shapediver.com:8443/api",
      "http://127.0.0.1:8080/api",
      "file:///etc/passwd",
    ]) {
      assert.throws(() => assertAllowedUrl(policy, "backend", bad), EgressError, bad);
    }
    assert.throws(() => assertAllowedUrl(policy, "platform", `${BACKEND}/x`), EgressError);
  });

  it("allows only ShapeDiver hosts as the platform URL (M1 plan, D9)", () => {
    for (const good of ["https://app.shapediver.com", "https://staging.shapediver.com", "https://APP.SHAPEDIVER.COM", "https://shapediver.com"]) {
      const custom = policyFor(good);
      assert.equal(assertAllowedUrl(custom, "platform", `${custom.platformOrigin}/oauth/token`).protocol, "https:", good);
    }
    for (const bad of [
      "http://app.shapediver.com",
      "https://platform.example.net",
      "https://evil.example",
      "https://app.shapediver.com.evil.example",
      "https://user@app.shapediver.com",
      "https://app.shapediver.com:8443",
      "https://app.shapediver.com.",
      "https://xn--shapedver-dtb.com",
      "https://app.xn--shapedver-dtb.com",
      "https://203.0.113.7",
      "https://[::1]",
      "https://appshapediver.com",
      "https://app.shapediver.com/api",
      "https://app.shapediver.com/?x=1",
      "not a url",
    ]) {
      assert.throws(() => policyFor(bad), EgressError, bad);
    }
  });

  it("refuses to send a key to a platform URL outside ShapeDiver: no request at all", async () => {
    const seen: string[] = [];
    const ctx = new ServerContext({
      env: { SHAPEDIVER_ACCESS_KEY_ID: "dummy-id", SHAPEDIVER_ACCESS_KEY_SECRET: "dummy-secret", SHAPEDIVER_PLATFORM_URL: "https://platform.example.net" },
      clientId: "test-client",
      fetch: async (input) => {
        seen.push(String(input));
        throw new Error("no request expected");
      },
    });
    const connection = ctx.connection();
    assert.equal(connection.ok, false);
    assert.deepEqual(seen, []);
  });

  it("reaches local compute only on 127.0.0.1 with a port", () => {
    assert.equal(assertAllowedUrl(policy, "local", "http://127.0.0.1:8123/api/v2/ticket/x").port, "8123");
    for (const bad of ["http://localhost:8123/x", "http://127.0.0.1/x", "https://127.0.0.1:8123/x", "http://10.0.0.1:8123/x", "http://127.0.0.1:80/x"]) {
      assert.throws(() => assertAllowedUrl(policy, "local", bad), EgressError, bad);
    }
  });

  it("allows only the read-only Platform endpoints", () => {
    const u = (p: string) => new URL(PLATFORM + p);
    assert.doesNotThrow(() => assertAllowedEndpoint("platform", "POST", u("/api/v1/models/query"), {}));
    assert.doesNotThrow(() => assertAllowedEndpoint("platform", "GET", u("/api/v1/models/abc?embed=backend_system,user")));
    assert.doesNotThrow(() => assertAllowedEndpoint("platform", "POST", u("/api/v1/tokens"), { id: "m", scope: ["group.analytics"] }));
    const blocked: Array<[string, string, unknown?]> = [
      ["DELETE", "/api/v1/models/abc"],
      ["PATCH", "/api/v1/models/abc"],
      ["POST", "/api/v1/models"],
      ["POST", "/api/v1/apitokens"],
      ["POST", "/api/v1/user_secrets/query"],
      ["GET", "/api/v1/users/abc/apiclients"],
      ["POST", "/api/v1/models/iframe/slug"],
      ["GET", "/api/v1/models/abc?embed=ticket"],
      ["GET", "/api/v1/models/abc?embed=backend_system,token_owner"],
      ["POST", "/api/v1/models/query", { embed: ["backend_ticket"] }],
      ["POST", "/api/v1/tokens", { id: "m", scope: ["group.owner"] }],
      ["POST", "/api/v1/tokens", { id: "m" }],
    ];
    for (const [m, p, body] of blocked) assert.throws(() => assertAllowedEndpoint("platform", m, u(p), body), EgressError, `${m} ${p}`);
    assert.deepEqual([...ALLOWED_TOKEN_SCOPES].sort(), ["group.analytics", "group.export", "group.view"]);
  });

  it("allows only the read and session endpoints of the Geometry Backend and local compute", () => {
    const b = (p: string) => new URL(BACKEND + p);
    for (const [m, p] of [
      ["GET", "/api/v2/model/g1/computations"],
      ["GET", "/api/v2/model/g1/sessions"],
      ["GET", "/api/v2/model/g1"],
      ["PUT", "/api/v2/analytics/credit-metrics"],
      ["POST", "/api/v2/model/g1/session"],
      ["PUT", "/api/v2/session/s1/output"],
      ["PUT", "/api/v2/session/s1/export/cache"],
      ["POST", "/api/v2/session/s1/close"],
    ]) assert.doesNotThrow(() => assertAllowedEndpoint("backend", m as string, b(p as string)), `${m} ${p}`);
    for (const [m, p] of [
      ["DELETE", "/api/v2/model/g1"],
      ["PATCH", "/api/v2/model/g1/config"],
      ["GET", "/api/v2/model/g1/file/download"],
      ["POST", "/api/v2/session/s1/file/upload"],
      ["POST", "/api/v2/ticket/t1"],
      ["GET", "/api/v2/system/workers/info"],
    ]) assert.throws(() => assertAllowedEndpoint("backend", m as string, b(p as string)), EgressError, `${m} ${p}`);
    const l = (p: string) => new URL(`http://127.0.0.1:8123${p}`);
    assert.doesNotThrow(() => assertAllowedEndpoint("local", "POST", l("/api/v2/ticket/t1")));
    assert.throws(() => assertAllowedEndpoint("local", "GET", l("/api/v2/model/g1/computations")), EgressError);
  });
});

describe("http client", () => {
  const redactor = new Redactor();
  const sleep = async () => undefined;

  it("keeps credentials inside their origin", async () => {
    const mock = new MockFetch().on("GET", /./, { body: {} });
    const http = new HttpClient(mock.fetch, policyFor(PLATFORM), redactor, sleep);
    await assert.rejects(
      http.json({ service: "backend", method: "GET", url: `${BACKEND}/api/v2/model/g1`, auth: { token: "t-platform", origin: PLATFORM } }),
      /credential boundary/,
    );
    await assert.rejects(
      http.json({ service: "backend", method: "GET", url: "https://other.shapediver.com/api/v2/model/g1", auth: { token: "t-b", origin: BACKEND } }),
      /credential boundary/,
    );
    assert.equal(mock.calls.length, 0);
    await http.json({ service: "backend", method: "GET", url: `${BACKEND}/api/v2/model/g1`, auth: { token: "t-b", origin: BACKEND } });
    assert.equal(mock.calls[0]?.headers["Authorization"], "Bearer t-b");
    assert.equal(mock.calls[0]?.redirect, "error");
  });

  it("retries 503 and turns errors into redacted ApiErrors", async () => {
    let n = 0;
    const r = new Redactor();
    r.add("secret-in-error-1");
    const mock = new MockFetch()
      .on("GET", /\/api\/v2\/model\/a$/, () => (++n === 1 ? { status: 503 } : { body: { ok: 1 } }))
      .on("GET", /\/api\/v2\/model\/b$/, { status: 403, body: { error: "SdErrorForbidden", desc: "denied for secret-in-error-1" } });
    const http = new HttpClient(mock.fetch, policyFor(PLATFORM), r, sleep);
    assert.deepEqual(await http.json({ service: "backend", method: "GET", url: `${BACKEND}/api/v2/model/a` }), { ok: 1 });
    await assert.rejects(http.json({ service: "backend", method: "GET", url: `${BACKEND}/api/v2/model/b` }), (e: unknown) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.status, 403);
      assert.ok(!e.message.includes("secret-in-error-1"));
      assert.match(e.hint, /Permission denied/);
      return true;
    });
  });

  it("keeps 17-digit integers as strings", () => {
    const v = parseJsonKeepingLongInts('{"timestamp": 20261126235959999, "n": [1, 20261126000000001], "small": 42}') as Record<string, unknown>;
    assert.equal(v["timestamp"], "20261126235959999");
    assert.deepEqual(v["n"], [1, "20261126000000001"]);
    assert.equal(v["small"], 42);
  });
});

describe("time", () => {
  it("parses inclusive day periods in UTC", () => {
    const p = parsePeriod("2026-10-01", "2026-10-31");
    assert.equal(p.from.toISOString(), "2026-10-01T00:00:00.000Z");
    assert.equal(p.to.toISOString(), "2026-11-01T00:00:00.000Z");
    assert.equal(parseTime("2026-10-01T12:00").toISOString(), "2026-10-01T12:00:00.000Z");
    assert.throws(() => parsePeriod("2026-10-05", "2026-10-01"), RangeError);
    assert.throws(() => parseTime("2026-02-30"), RangeError);
    assert.throws(() => parseTime("yesterday"), RangeError);
  });

  it("converts 17-digit timestamps both ways", () => {
    const d = new Date("2026-11-26T23:59:58.123Z");
    assert.equal(toSdTimestamp(d), "20261126235958123");
    assert.equal(sdTimestampToMs("20261126235958123"), d.getTime());
    assert.equal(sdTimestampToMs("20261126235958"), d.getTime() - 123);
    assert.ok(Number.isNaN(sdTimestampToMs("garbage")));
    assert.equal(creditTimestamp(d, "month"), "202611");
    assert.equal(creditTimestamp(d, "day"), "20261126");
    assert.equal(creditTimestamp(d, "hour"), "2026112623");
  });
});

describe("keyed queue", () => {
  it("runs one task at a time per key, in order, and survives failures", async () => {
    const q = new KeyedQueue();
    const log: string[] = [];
    let active = 0;
    let maxActive = 0;
    const task = (name: string, fail = false) => async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      log.push(name);
      active--;
      if (fail) throw new Error(name);
      return name;
    };
    const results = await Promise.allSettled([q.run("doc", task("a")), q.run("doc", task("b", true)), q.run("doc", task("c"))]);
    assert.deepEqual(log, ["a", "b", "c"]);
    assert.equal(maxActive, 1);
    assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
  });
});
