// Review findings X02 (cuts must not leave a secret's start), X03 (field-aware structured
// redaction) and X05 (key, depth, total-size and response-body limits). Synthetic values only.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIMITS } from "../src/config.ts";
import { readLimited } from "../src/http.ts";
import { CUT_MARKER, Redactor } from "../src/redact.ts";
import { limitDeep, text, toCallToolResult } from "../src/results.ts";

const SECRET = "synthetic-secret-value-0123456789abcdef";

function redactor(): Redactor {
  const r = new Redactor();
  r.add(SECRET);
  return r;
}

describe("redaction before and across cuts (X02)", () => {
  it("a registered secret cut by text() leaves no prefix", () => {
    const cut = text(`name ${SECRET}`, 20) as string;
    assert.ok(cut.includes(CUT_MARKER));
    const out = redactor().redact(cut);
    assert.ok(!out.includes(SECRET.slice(0, 8)), out);
  });

  it("a registered secret across the limitDeep cut leaves no prefix in a tool result", () => {
    const long = `${"x".repeat(LIMITS.maxString - 10)}${SECRET}`;
    const result = toCallToolResult({ data: { description: long } }, redactor());
    const textOut = (result.content[0] as { text: string }).text;
    assert.ok(!textOut.includes(SECRET.slice(0, 8)), "prefix survived");
  });

  it("a secret used as an object key is redacted in the data and in the truncation paths", () => {
    const data: Record<string, unknown> = { [SECRET]: "y".repeat(LIMITS.maxString + 5) };
    const result = toCallToolResult({ data }, redactor());
    assert.ok(!JSON.stringify(result.structuredContent).includes(SECRET.slice(0, 8)));
  });
});

describe("field-aware structured redaction (X03)", () => {
  it("removes unregistered opaque values under credential field names", () => {
    const value = {
      settings: { backend_ticket: "opaque1234", key_secret: "abc", nested: [{ access_token: 42 }], Authorization: "Basic x" },
      ticket: "t-1",
    };
    const out = new Redactor().redactDeep(value) as Record<string, any>;
    assert.equal(out.settings.backend_ticket, "[redacted]");
    assert.equal(out.settings.key_secret, "[redacted]");
    assert.equal(out.settings.nested[0].access_token, "[redacted]");
    assert.equal(out.settings.Authorization, "[redacted]");
    assert.equal(out.ticket, "[redacted]");
  });

  it("keeps non-secret metadata objects under such a name (whoami's token info)", () => {
    const out = new Redactor().redactDeep({ token: { scopes: ["models-read"], expires_at: "2026-11-28T12:00:00Z" } }) as Record<string, any>;
    assert.deepEqual(out.token.scopes, ["models-read"]);
    assert.equal(out.token.expires_at, "2026-11-28T12:00:00Z");
  });
});

describe("size limits (X05)", () => {
  it("caps fields per object and nesting depth", () => {
    const wide: Record<string, number> = {};
    for (let i = 0; i < LIMITS.maxKeys + 50; i++) wide[`k${i}`] = i;
    let deep: unknown = "leaf";
    for (let i = 0; i < LIMITS.maxDepth + 5; i++) deep = { d: deep };
    const { value, cut } = limitDeep({ wide, deep });
    assert.equal(Object.keys((value as any).wide).length, LIMITS.maxKeys);
    assert.ok(cut.some((p) => p.includes("fields}")));
    assert.ok(cut.some((p) => p.includes("(depth)")));
  });

  it("replaces a result over the total budget by a structured summary", () => {
    const settings: Record<string, string> = {};
    for (let i = 0; i < LIMITS.maxKeys; i++) settings[`s${i}`] = "z".repeat(LIMITS.maxString);
    const result = toCallToolResult({ data: { settings } }, new Redactor());
    const data = result.structuredContent as Record<string, unknown>;
    assert.equal(data["result_too_large"], true);
    assert.ok(Buffer.byteLength(JSON.stringify(data)) < LIMITS.maxResultBytes);
  });

  it("refuses response bodies over the limit, declared or streamed", async () => {
    const declared = new Response("x".repeat(10), { headers: { "content-length": "999999999" } });
    await assert.rejects(readLimited(declared, 100), RangeError);
    const streamed = new Response("y".repeat(500));
    await assert.rejects(readLimited(streamed, 100), RangeError);
    assert.equal(await readLimited(new Response("ok"), 100), "ok");
  });
});

describe("export_computation_log records (X04)", () => {
  it("keeps only documented fields and redacts credentials inside params and msg", async () => {
    const { sanitizeLogRecord } = await import("../src/tools/insights.ts");
    const r = redactor();
    const { record, dropped } = sanitizeLogRecord(
      {
        id: "m-1",
        compute_request_id: "c-1",
        params: { p1: `value ${SECRET}`, ticket: "opaque-ticket-value", nested: { key_secret: "zzz" } },
        msg: "failed: Authorization: Bearer abc.def.ghi",
        stats: { time_wait: 1 },
        request: { ip: "203.0.113.7" },
        internal_debug: "x",
      },
      r,
    );
    const textOut = JSON.stringify(record);
    assert.deepEqual(dropped.sort(), ["internal_debug", "request"]);
    assert.ok(!textOut.includes(SECRET.slice(0, 8)));
    assert.ok(!textOut.includes("opaque-ticket-value"));
    assert.ok(!textOut.includes("zzz"));
    assert.ok(!textOut.includes("abc.def.ghi"));
    assert.ok(!textOut.includes("203.0.113.7"));
    assert.equal((record["stats"] as Record<string, number>)["time_wait"], 1);
  });
});

describe("session origins never carry IP addresses (X14)", () => {
  it("replaces IP-literal hosts and keeps names", async () => {
    const { stripUrl, IP_HOST } = await import("../src/analysis/sessions.ts");
    assert.equal(stripUrl("http://127.0.0.1:8080/app?x=1"), `http://${IP_HOST}:8080/app`);
    assert.equal(stripUrl("https://[2001:db8::1]/p"), `https://${IP_HOST}/p`);
    assert.equal(stripUrl("http://2130706433/x"), `http://${IP_HOST}/x`);
    assert.equal(stripUrl("https://shop.example.org/p?email=a@b.c"), "https://shop.example.org/p");
    assert.ok(!String(stripUrl("not a url 198.51.100.4/x?q")).includes("198.51.100.4"));
  });
});
