import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { DirectoryDiscovery, parseDiscoveryFile } from "../src/local/discovery.ts";
import { callTool, callToolIn, TOOLS } from "../src/server.ts";
import { buildInterfaceTools } from "../src/tools/models.ts";
import { connectedAccount, FOREIGN_MODEL, ok, ORG_MODEL, OWN_MODEL, RUN_TICKET, sd, sessionResponse } from "./fixtures.ts";
import { BACKEND, backendTokenValue, KEY_ID, KEY_SECRET, makeContext, MockFetch, ORG_ID, PLATFORM, platformToken, resultData, USER_ID } from "./helpers.ts";

const SECRETS = [KEY_ID, KEY_SECRET, platformToken, backendTokenValue, RUN_TICKET];

function assertNoSecrets(value: unknown): void {
  const json = JSON.stringify(value);
  for (const s of SECRETS) assert.ok(!json.includes(s), "a secret leaked into a tool result");
}

async function call(mock: MockFetch | null, name: string, args: unknown, options = {}) {
  const ctx = makeContext(mock, options);
  const result = await callTool(ctx, name, args);
  assertNoSecrets(result);
  return { result, data: resultData(result as never), ctx };
}

/** Like `call`, over the tool list built with the local target switched on (it is off in M1, D21). */
async function callLocal(mock: MockFetch | null, name: string, args: unknown, options = {}) {
  const ctx = makeContext(mock, options);
  const result = await callToolIn(buildInterfaceTools(true), ctx, name, args);
  assertNoSecrets(result);
  return { result, data: resultData(result as never), ctx };
}

const MINIMAL_ARGS: Record<string, unknown> = {
  whoami: {},
  list_models: {},
  get_model: { model: "my-model" },
  get_model_interface: { model: "my-model" },
  compute: { model: "my-model", parameters: {} },
  export: { model: "my-model", export: "e-stl", parameters: {} },
  list_saved_states: { model: "my-model" },
  get_embed_links: { model: "my-model" },
  get_credit_usage: { scope: "user", granularity: "day", from: "2026-10-01", to: "2026-10-31" },
  get_computation_stats: { models: ["my-model"], from: "2026-10-01", to: "2026-10-31" },
  export_computation_log: { model: "my-model", from: "2026-10-01", to: "2026-10-02", path: "log.jsonl", confirm: true },
  get_session_analytics: { model: "my-model", from: "2026-10-01", to: "2026-10-31" },
  list_notifications: {},
};

describe("tool definitions", () => {
  it("exposes the 13 M1 tools with read-only annotations and skill pointers", () => {
    assert.deepEqual(TOOLS.map((t) => t.name).sort(), Object.keys(MINIMAL_ARGS).sort());
    for (const t of TOOLS) {
      assert.equal(t.annotations.destructiveHint, false, t.name);
      assert.equal(t.annotations.openWorldHint, true, t.name);
      assert.equal(t.annotations.readOnlyHint, t.name !== "export_computation_log", t.name);
      assert.match(t.description, /shapediver-(models|model-insights|setup) skill/, t.name);
    }
    for (const name of ["compute", "export"]) assert.match(TOOLS.find((t) => t.name === name)?.description ?? "", /credits/);
  });
});

describe("not connected", () => {
  for (const name of Object.keys(MINIMAL_ARGS)) {
    it(`${name} explains how to connect when credentials are absent`, async () => {
      const mock = new MockFetch();
      const { data, result } = await call(mock, name, MINIMAL_ARGS[name], { env: { SHAPEDIVER_ACCESS_KEY_ID: "${SHAPEDIVER_ACCESS_KEY_ID}" } });
      assert.equal(data["connected"], false);
      assert.equal(data["reason"], "credentials_absent");
      assert.equal(data["setup_skill_if_user_asks_how_to_connect"], "shapediver-setup");
      assert.match(String(data["message"]), /Only if the user asks how to connect/);
      assert.match(String(data["message"]), /secure prompt/);
      assert.match(String(data["message"]), /never in the chat/);
      assert.notEqual(result.isError, true);
      assert.equal(mock.calls.length, 0);
    });
  }

  it("reports an unconfigured OAuth client instead of signing in", async () => {
    const mock = new MockFetch();
    const { data } = await call(mock, "whoami", {}, { clientId: "" });
    assert.equal(data["reason"], "oauth_client_not_configured");
    assert.match(String(data["detail"]), /not connected: OAuth client not configured/);
    assert.equal(mock.calls.length, 0);
  });
});

describe("account and model tools", () => {
  it("whoami shows account, plan, scopes and expiry without secrets", async () => {
    const mock = connectedAccount();
    const { data } = await call(mock, "whoami", {});
    assert.equal(data["connected"], true);
    assert.deepEqual((data["account"] as Record<string, unknown>)["id"], USER_ID);
    assert.equal((data["account"] as Record<string, unknown>)["email"], "designer@example.org");
    assert.deepEqual(data["plan"], { subscription_name: "Pro", subscription_status: "active" });
    assert.deepEqual((data["token"] as Record<string, unknown>)["scopes"], ["models-read", "tokens", "users-read"]);
    const login = mock.callsTo(/oauth\/token/)[0];
    assert.deepEqual(login?.body, { grant_type: "password", client_id: "test-client", username: KEY_ID, password: KEY_SECRET });
  });

  it("list_models filters to the user's and the organization's models", async () => {
    const mock = connectedAccount().on("POST", /\/api\/v1\/models\/query$/, ok({ result: [OWN_MODEL], pagination: { next_offset: "abc" } }));
    const { data } = await call(mock, "list_models", { query: "chair", status: "done", created_after: "2026-01-01", limit: 5 });
    const body = mock.callsTo(/models\/query/)[0]?.body as Record<string, Record<string, unknown>>;
    assert.deepEqual(body["filters"]?.["user_id[=]|organization_id[=]"], [USER_ID, ORG_ID]);
    assert.deepEqual(body["filters"]?.["title[%]|slug[%]"], ["%chair%", "%chair%"]);
    assert.equal(body["filters"]?.["status[=]"], "done");
    assert.equal(body["filters"]?.["created_at[>=]"], Date.UTC(2026, 0, 1) / 1000);
    assert.deepEqual(body["sorters"], { created_at: "desc" } as never);
    assert.equal(body["limit"], 5 as never);
    assert.equal(data["next_offset"], "abc");
    assert.deepEqual((data["models"] as Array<Record<string, unknown>>)[0]?.["backend_system"], { alias: "sdr8euc1", model_view_url: BACKEND });
  });

  it("list_models never returns the ticket fields a model record carries", async () => {
    const withTickets = { ...OWN_MODEL, ticket: "ticket-secret-1", backend_ticket: "ticket-secret-2", author_ticket: "ticket-secret-3" };
    const mock = connectedAccount().on("POST", /\/api\/v1\/models\/query$/, ok({ result: [withTickets], pagination: {} }));
    const { data } = await call(mock, "list_models", {});
    assert.ok(!JSON.stringify(data).includes("ticket-secret"));
  });

  it("get_model returns check, settings, statistics and compute limits; tokens stay in their origin", async () => {
    const mock = connectedAccount().on("GET", /\/api\/v2\/model\/g-0001$/, {
      body: { statistic: { numcomp: 12, numsessions: 4 }, setting: { compute: { max_comp_time: 30000, num_loaded_min: 1 } } },
    });
    const { data } = await call(mock, "get_model", { model: "my-model" });
    assert.deepEqual(data["check"], { stat: "confirmed", msg: "Model check passed", blocking_reasons: OWN_MODEL.blocking_reasons });
    assert.deepEqual(data["statistic"], { numcomp: 12, numsessions: 4 });
    assert.deepEqual((data["compute_limits"] as Record<string, unknown>)["max_comp_time"], 30000);
    assert.equal(data["description"], OWN_MODEL.description);
    const modelGet = mock.callsTo(/\/api\/v1\/models\/my-model/)[0];
    assert.match(modelGet?.url ?? "", /embed=backend_system%2Cbackend_properties/);
    assert.ok(!/ticket|token_/.test(decodeURIComponent(modelGet?.url ?? "")));
    for (const c of mock.calls) {
      const auth = c.headers["Authorization"];
      if (c.url.startsWith(BACKEND)) assert.equal(auth, `Bearer ${backendTokenValue}`);
      if (c.url.startsWith(PLATFORM) && auth) assert.equal(auth, `Bearer ${platformToken}`);
    }
    const tokenBody = mock.callsTo(/\/api\/v1\/tokens$/)[0]?.body;
    assert.deepEqual(tokenBody, { id: "m-0001", scope: ["group.analytics"] });
  });

  it("refuses models of other customers and accepts organization models", async () => {
    const mock = connectedAccount();
    const foreign = await call(mock, "get_embed_links", { model: FOREIGN_MODEL.slug });
    assert.equal(foreign.result.isError, true);
    assert.match(JSON.stringify(foreign.data), /not in your account/);
    const org = await call(mock, "get_embed_links", { model: ORG_MODEL.slug });
    assert.notEqual(org.result.isError, true);
    assert.equal(org.data["app_builder_url"], "https://www.shapediver.com/app/builder/v1/main/latest/?slug=org-model");
    assert.equal(org.data["model_page_url"], "https://www.shapediver.com/app/m/org-model");
    assert.equal(org.data["model_view_url"], BACKEND);
  });

  it("does not follow a model_view_url outside ShapeDiver (SSRF)", async () => {
    const mock = new MockFetch()
      .on("POST", /\/api\/v1\/tokens$/, ok({ access_token: backendTokenValue, model_view_url: "https://attacker.example.net", guid: "g-0001" }));
    connectedAccount(mock);
    const { data, result } = await call(mock, "get_model_interface", { model: "my-model" });
    assert.equal(result.isError, true);
    assert.equal((data["error"] as Record<string, unknown>)["kind"], "blocked");
    assert.equal(mock.calls.filter((c) => c.url.includes("attacker")).length, 0);
  });

  it("get_model_interface reads the model's definitions without opening a session", async () => {
    const { sessionId: _unused, ...definitions } = sessionResponse();
    const mock = connectedAccount().on("GET", /\/api\/v2\/model\/g-0001$/, { body: { model: { id: "g-0001" }, statistic: {}, setting: {}, ...definitions } });
    const { data } = await call(mock, "get_model_interface", { model: "m-0001" });
    const params = (data["parameters"] as { items: Array<Record<string, unknown>> }).items;
    assert.deepEqual(params.map((p) => p["id"]), ["p-width", "p-color"]);
    assert.equal((data["exports"] as { items: Array<Record<string, unknown>> }).items[0]?.["name"], "STL download");
    assert.equal(mock.callsTo(/\/session$/).length, 0);
    assert.deepEqual(mock.callsTo(/\/api\/v1\/tokens$/)[0]?.body, { id: "m-0001", scope: ["group.view"] });
  });

  it("get_model_interface never opens a session, even when the definitions are missing", async () => {
    const mock = connectedAccount().on("GET", /\/api\/v2\/model\/g-0001$/, { body: { model: { id: "g-0001" }, statistic: {}, setting: {} } });
    const { data, result } = await call(mock, "get_model_interface", { model: "m-0001" });
    assert.equal(result.isError, true);
    assert.match(String((data["error"] as Record<string, unknown>)["message"]), /no parameter or output definitions/);
    assert.equal(mock.callsTo(/\/session$/).length, 0);
  });

  it("compute maps parameter names, polls delayed outputs and closes the session", async () => {
    let cachePolls = 0;
    const mock = connectedAccount()
      .on("POST", /\/api\/v2\/model\/g-0001\/session$/, { status: 201, body: sessionResponse() })
      .on("PUT", /\/api\/v2\/session\/s-0001\/output$/, {
        body: { outputs: { "o-mesh": { id: "o-mesh", name: "Mesh", version: "v1", delay: 500 }, "o-price": { id: "o-price", name: "Price", version: "v2", content: [{ format: "data", data: 42 }] } } },
      })
      .on("PUT", /\/api\/v2\/session\/s-0001\/output\/cache$/, () => {
        cachePolls++;
        return { body: { outputs: { "o-mesh": { id: "o-mesh", name: "Mesh", version: "v1", status_computation: "success", bbmin: [0, 0, 0], bbmax: [1, 1, 1], content: [{ format: "glb", size: 2048, href: `${BACKEND}/api/v2/session/s-0001/output/abc` }] } } } };
      })
      .on("POST", /\/close$/, { body: {} });
    const { data } = await call(mock, "compute", { model: "my-model", parameters: { Width: 800, Color: "1" } });
    assert.deepEqual(mock.callsTo(/\/output$/)[0]?.body, { "p-width": "800", "p-color": "1" });
    assert.deepEqual(mock.callsTo(/\/output\/cache$/)[0]?.body, { "o-mesh": "v1" });
    assert.equal(cachePolls, 1);
    const outputs = data["outputs"] as Array<Record<string, unknown>>;
    const mesh = outputs.find((o) => o["id"] === "o-mesh") as Record<string, unknown>;
    assert.equal(mesh["pending"], false);
    assert.equal((mesh["content"] as { items: Array<Record<string, unknown>> }).items[0]?.["size"], 2048);
    assert.equal(data["timed_out"], false);
    assert.match(String(data["credits"]), /one credit, also when the result came from the cache/);
    assert.equal(mock.callsTo(/\/close$/).length, 1);
  });

  it("compute rejects unknown parameters and still closes the session", async () => {
    const mock = connectedAccount()
      .on("POST", /\/api\/v2\/model\/g-0001\/session$/, { status: 201, body: sessionResponse() })
      .on("POST", /\/close$/, { body: {} });
    const { data, result } = await call(mock, "compute", { model: "my-model", parameters: { Height: 1 } });
    assert.equal(result.isError, true);
    assert.match(String((data["error"] as Record<string, unknown>)["message"]), /unknown parameters: "Height"/);
    assert.equal(mock.callsTo(/\/close$/).length, 1);
    assert.equal(mock.callsTo(/\/output$/).length, 0);
  });

  describe("session reuse (D24)", () => {
    const priceOutput = { body: { outputs: { "o-price": { id: "o-price", name: "Price", version: "v2", content: [{ format: "data", data: 42 }] } } } };
    const computeMock = () =>
      connectedAccount()
        .on("POST", /\/api\/v2\/model\/g-0001\/session$/, { status: 201, body: sessionResponse() })
        .on("PUT", /\/api\/v2\/session\/s-0001\/output$/, priceOutput)
        .on("POST", /\/close$/, { body: {} });

    it("reuses one session for consecutive computes of the same model and closes it on shutdown", async () => {
      const mock = computeMock();
      const ctx = makeContext(mock, { sessionIdleMs: 60_000 });
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 800 } });
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 900 } });
      assert.equal(mock.callsTo(/\/session$/).length, 1);
      assert.equal(mock.callsTo(/\/output$/).length, 2);
      assert.equal(mock.callsTo(/\/close$/).length, 0);
      assert.equal(ctx.sessions.size, 1);
      await ctx.sessions.closeAll();
      assert.equal(mock.callsTo(/\/close$/).length, 1);
      assert.equal(ctx.sessions.size, 0);
    });

    it("closes a session after it was idle", async () => {
      const mock = computeMock();
      const ctx = makeContext(mock, { sessionIdleMs: 5 });
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 800 } });
      assert.equal(mock.callsTo(/\/close$/).length, 0);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(mock.callsTo(/\/close$/).length, 1);
      assert.equal(ctx.sessions.size, 0);
    });

    it("closes the session after a failed call and opens a new one for the next", async () => {
      const mock = computeMock();
      const ctx = makeContext(mock, { sessionIdleMs: 60_000 });
      await callTool(ctx, "compute", { model: "my-model", parameters: { Height: 1 } });
      assert.equal(mock.callsTo(/\/close$/).length, 1);
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 800 } });
      assert.equal(mock.callsTo(/\/session$/).length, 2);
      await ctx.sessions.closeAll();
    });

    it("does not reuse a session that is too old or whose backend token is about to expire", async () => {
      const mock = computeMock();
      let now = Date.UTC(2026, 10, 26, 12, 0, 0);
      const ctx = makeContext(mock, { sessionIdleMs: 60 * 60_000, now: () => now });
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 800 } });
      now += 50 * 60_000;
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 900 } });
      assert.equal(mock.callsTo(/\/session$/).length, 2);
      assert.equal(mock.callsTo(/\/close$/).length, 1);
      await ctx.sessions.closeAll();
    });

    it("keeps separate sessions for compute and export of the same model (different token scopes)", async () => {
      const mock = computeMock().on("PUT", /\/api\/v2\/session\/s-0001\/export$/, {
        body: { exports: { "e-stl": { id: "e-stl", name: "STL download", status_computation: "success", content: [] } } },
      });
      const ctx = makeContext(mock, { sessionIdleMs: 60_000 });
      await callTool(ctx, "compute", { model: "my-model", parameters: { Width: 800 } });
      await callTool(ctx, "export", { model: "my-model", export: "STL download", parameters: {} });
      assert.equal(mock.callsTo(/\/session$/).length, 2);
      assert.equal(ctx.sessions.size, 2);
      await ctx.sessions.closeAll();
      assert.equal(mock.callsTo(/\/close$/).length, 2);
    });
  });

  it("export runs an export by name with an export token and returns download links", async () => {
    const mock = connectedAccount()
      .on("POST", /\/api\/v2\/model\/g-0001\/session$/, { status: 201, body: sessionResponse() })
      .on("PUT", /\/api\/v2\/session\/s-0001\/export$/, {
        body: { exports: { "e-stl": { id: "e-stl", name: "STL download", status_computation: "success", filename: "chair.stl", content: [{ format: "stl", size: 999, contentType: "model/stl", href: `${BACKEND}/api/v2/session/s-0001/export/xyz` }] } } },
      })
      .on("POST", /\/close$/, { body: {} });
    const { data } = await call(mock, "export", { model: "my-model", export: "STL download", parameters: { "p-width": "700" } });
    assert.deepEqual(mock.callsTo(/\/export$/)[0]?.body, { parameters: { "p-width": "700" }, exports: ["e-stl"] });
    assert.deepEqual(mock.callsTo(/\/api\/v1\/tokens$/)[0]?.body, { id: "m-0001", scope: ["group.view", "group.export"] });
    const exp = data["export"] as Record<string, unknown>;
    assert.equal((exp["downloads"] as { items: Array<Record<string, unknown>> }).items[0]?.["format"], "stl");
  });

  it("list_saved_states queries by model id", async () => {
    const mock = connectedAccount().on("POST", /\/api\/v1\/saved_states\/query$/, ok({ result: [{ id: "ss1", name: "Blue", created_at: 1_790_000_000, parameters: { "p-color": "1" } }], pagination: {} }));
    const { data } = await call(mock, "list_saved_states", { model: "my-model" });
    assert.deepEqual((mock.callsTo(/saved_states/)[0]?.body as Record<string, unknown>)["filters"], { "model_id[=]": "m-0001" });
    assert.equal((data["saved_states"] as { items: Array<Record<string, unknown>> }).items[0]?.["name"], "Blue");
  });
});

describe("analysis tools", () => {
  const records = [
    { id: "l1", compute_request_id: "l1", timestamp: sd("2026-10-01T10:00:00Z"), status: "success", stats: { time_model_open: 1000, time_model_prepare: 500, time_completion: 1600 } },
    { id: "c1", compute_request_id: "r1", timestamp: sd("2026-10-01T10:00:02Z"), status: "success", exports: {}, stats: { time_wait: 1500, time_solver: 300, time_processing: 400, time_completion: 1900 } },
    { id: "old", compute_request_id: "r0", timestamp: sd("2026-09-01T10:00:00Z"), status: "success", stats: {} },
  ];

  it("get_computation_stats covers several models with one analytics token per backend system", async () => {
    const mock = connectedAccount().on("GET", /\/api\/v2\/model\/g-000[12]\/computations$/, { body: { computations: records, pagination: {} } });
    const { data } = await call(mock, "get_computation_stats", { models: ["my-model", "org-model"], from: "2026-10-01", to: "2026-10-31" });
    const tokenCalls = mock.callsTo(/\/api\/v1\/tokens$/);
    assert.equal(tokenCalls.length, 1);
    assert.deepEqual(tokenCalls[0]?.body, { ids: ["m-0001", "m-0002"], scope: ["group.analytics"] });
    const models = data["models"] as Array<Record<string, unknown>>;
    assert.equal(models.length, 2);
    assert.deepEqual(models[0]?.["counts"], { computations: 1, exports: 0, loads: 1, failed: 0, excluded: 0 });
    assert.equal(models[0]?.["dropped_outside_period"], 1);
    assert.match(String(data["method"]), /interpolation/);
  });

  it("get_session_analytics returns summaries without IP addresses", async () => {
    const mock = connectedAccount().on("GET", /\/api\/v2\/model\/g-0001\/sessions$/, {
      body: { sessions: [{ id: "s", status: "finalized", openedAt: sd("2026-10-03T08:00:00Z"), statistics: { billableCount: 1, duration: 60 }, request: { ip: "198.51.100.23", headers: { origin: "https://example.org" } } }], pagination: {} },
    });
    const { data } = await call(mock, "get_session_analytics", { model: "my-model", from: "2026-10-01", to: "2026-10-31" });
    assert.ok(!JSON.stringify(data).includes("198.51.100.23"));
    assert.equal(data["sessions"], 1);
  });

  it("get_credit_usage filters on timestamp strings and sums the billable credits", async () => {
    const mock = connectedAccount().on("POST", /\/api\/v1\/user_credit_metrics\/query$/, ok({
      result: [
        { timestamp: "20261002", timestamp_type: "day", credits: 5, backend_system: { alias: "sdr8euc1" }, data: { isCompilationDone: false, loading: { credits: 2 } } },
        { timestamp: "20261001", timestamp_type: "day", credits: 7, backend_system: { alias: "sdr8euc1" }, data: { isCompilationDone: true } },
      ],
      pagination: {},
    }));
    const { data } = await call(mock, "get_credit_usage", { scope: "user", granularity: "day", from: "2026-10-01", to: "2026-10-31" });
    const filters = (mock.callsTo(/user_credit_metrics/)[0]?.body as Record<string, Record<string, unknown>>)["filters"];
    assert.deepEqual(filters, { user_id: USER_ID, timestamp_type: "day", "timestamp[>=]": "20261001", "timestamp[<=]": "20261031" });
    assert.ok(!JSON.stringify(filters).includes("timestamp_date"));
    assert.equal(data["total_credits"], 12);
    const items = (data["rows"] as { items: Array<Record<string, unknown>> }).items;
    assert.equal(items[0]?.["timestamp"], "20261001");
    assert.deepEqual(items.map((r) => r["aggregation_done"]), [true, false]);
    assert.equal(data["still_aggregating"], true);
    assert.match((data["notes"] as string[]).join(" "), /still being aggregated/);
  });

  it("get_credit_usage reports no aggregation note when every period is done or the flag is absent", async () => {
    const mock = connectedAccount().on("POST", /\/api\/v1\/user_credit_metrics\/query$/, ok({
      result: [
        { timestamp: "202609", timestamp_type: "month", credits: 4, data: { isCompilationDone: true } },
        { timestamp: "202610", timestamp_type: "month", credits: 2, data: {} },
      ],
      pagination: {},
    }));
    const { data } = await call(mock, "get_credit_usage", { scope: "user", granularity: "month", from: "2026-09-01", to: "2026-10-31" });
    const items = (data["rows"] as { items: Array<Record<string, unknown>> }).items;
    assert.deepEqual(items.map((r) => r["aggregation_done"]), [true, null]);
    assert.equal(data["still_aggregating"], false);
    assert.doesNotMatch((data["notes"] as string[]).join(" "), /still being aggregated/);
  });

  it("get_credit_usage per model uses Geometry Backend credit metrics with an analytics token", async () => {
    const mock = connectedAccount()
      .on("POST", /\/api\/v1\/organization_credit_metrics\/query$/, ok({ result: [], pagination: {} }))
      .on("PUT", /\/api\/v2\/analytics\/credit-metrics$/, { body: { analytics: { creditMetrics: [{ modelId: "g-0001", timestamp: "202610", isCompilationDone: false, limited: { sessions: { count: 3, credits: 3 } }, loading: { credits: 1, count: 1 } }] } } });
    const { data } = await call(mock, "get_credit_usage", { scope: "organization", granularity: "month", from: "2026-10-01", to: "2026-10-31", per_model: true, models: ["my-model"] });
    assert.deepEqual(mock.callsTo(/credit-metrics$/)[0]?.body, { parameters: [{ id: { modelIds: ["g-0001"] }, timestamp_from: "202610", timestamp_to: "202610" }] });
    const rows = ((data["per_model"] as Record<string, unknown>)["rows"] as { items: Array<Record<string, unknown>> }).items;
    assert.deepEqual(rows[0]?.["model"], { id: "m-0001", slug: "my-model" });
    assert.equal(rows[0]?.["aggregation_done"], false);
    assert.equal(data["still_aggregating"], true);
    const other = await call(connectedAccount(), "get_credit_usage", { scope: "organization", organization_id: "o-other", granularity: "day", from: "2026-10-01", to: "2026-10-02" });
    assert.equal(other.result.isError, true);
  });

  it("list_notifications filters by type, read state and date", async () => {
    const mock = connectedAccount().on("POST", /\/api\/v1\/notifications\/query$/, ok({
      result: [
        { id: "n1", type: "computation-failed", class: "model", level: "error", created_at: Date.UTC(2026, 9, 5) / 1000, read: false, description: "Computation failed", model: { id: "m-0001", slug: "my-model", title: "My Model" } },
        { id: "n0", type: "credit-limit-warning", class: "account", level: "warning", created_at: Date.UTC(2026, 8, 5) / 1000, read: false, description: "80% used" },
      ],
      pagination: {},
    }));
    const { data } = await call(mock, "list_notifications", { since: "2026-10-01", unread_only: true });
    const filters = (mock.callsTo(/notifications/)[0]?.body as Record<string, Record<string, unknown>>)["filters"];
    assert.ok((filters?.["type[,]"] as string[]).includes("credit-limit-warning"));
    assert.equal(filters?.["read[=]"], false);
    const items = (data["notifications"] as { items: Array<Record<string, unknown>> }).items;
    assert.deepEqual(items.map((n) => n["id"]), ["n1"]);
  });
});

describe("export_computation_log", () => {
  let home: string;
  let cwd: string;
  before(async () => {
    home = await mkdtemp(join(tmpdir(), "sd-home-"));
    cwd = await mkdtemp(join(tmpdir(), "sd-cwd-"));
  });
  after(async () => {
    await rm(home, { recursive: true, force: true });
    await rm(cwd, { recursive: true, force: true });
  });

  const logMock = () =>
    connectedAccount().on("GET", /\/api\/v2\/model\/g-0001\/computations$/, {
      text: `{"computations":[{"id":"c1","timestamp":${sd("2026-10-01T10:00:00.123Z")},"status":"success","stats":{"time_wait":5}},{"id":"c0","timestamp":${sd("2026-09-30T10:00:00Z")}}],"pagination":{}}`,
    });

  it("requires confirm: true", async () => {
    const { result, data } = await call(logMock(), "export_computation_log", { ...MINIMAL_ARGS["export_computation_log"] as object, confirm: false }, { home, cwd });
    assert.equal(result.isError, true);
    assert.equal((data["error"] as Record<string, unknown>)["kind"], "input");
    assert.match(String((data["error"] as Record<string, unknown>)["message"]), /confirm/);
  });

  it("refuses paths outside home and the working directory, and existing files", async () => {
    for (const path of ["/etc/shapediver.jsonl", join(tmpdir(), "elsewhere.jsonl"), "../outside.jsonl"]) {
      const { result, data } = await call(logMock(), "export_computation_log", { model: "my-model", from: "2026-10-01", to: "2026-10-01", path, confirm: true }, { home, cwd });
      assert.equal(result.isError, true, path);
      assert.match(String((data["error"] as Record<string, unknown>)["message"]), /inside the user's home|does not exist/, path);
    }
    await writeFile(join(cwd, "exists.jsonl"), "keep");
    const { result } = await call(logMock(), "export_computation_log", { model: "my-model", from: "2026-10-01", to: "2026-10-01", path: "exists.jsonl", confirm: true }, { home, cwd });
    assert.equal(result.isError, true);
    assert.equal(await readFile(join(cwd, "exists.jsonl"), "utf8"), "keep");
  });

  it("writes the records of the period as JSON Lines with exact timestamps", async () => {
    const { data } = await call(logMock(), "export_computation_log", { model: "my-model", from: "2026-10-01", to: "2026-10-01", path: "~/log.jsonl", confirm: true }, { home, cwd });
    assert.equal(data["records"], 1);
    const lines = (await readFile(join(home, "log.jsonl"), "utf8")).trim().split("\n");
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0] as string)["timestamp"], "20261001100000123");
  });
});

describe("local compute target (off in M1, D21)", () => {
  it("is off: no target input and no local wording on the model tools", () => {
    for (const name of ["get_model_interface", "compute", "export"]) {
      const tool = TOOLS.find((t) => t.name === name);
      assert.ok(tool, name);
      assert.ok(!("target" in tool.input), `${name} lists a target input`);
      assert.doesNotMatch(tool.description, /local/i, name);
    }
  });

  it("rejects a target argument while it is off", async () => {
    const { result } = await call(null, "compute", { model: "chair.gh", parameters: {}, target: "local" }, { env: {} });
    assert.equal(result.isError, true);
  });

  it("lists target and the local credit sentence when switched on", () => {
    for (const t of buildInterfaceTools(true)) assert.ok("target" in t.input, t.name);
    const text = buildInterfaceTools(true).find((t) => t.name === "compute")?.description ?? "";
    assert.match(text, /The local target consumes no credits\./);
  });

  let dir: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "sd-discovery-"));
    await writeFile(join(dir, "doc-a.json"), JSON.stringify({ port: 8123, ticket: RUN_TICKET, document_path: "C:\\Models\\chair.gh", document_id: "doc-a" }));
    await writeFile(join(dir, "evil.json"), JSON.stringify({ port: 8124, ticket: "x".repeat(10), host: "10.0.0.5" }));
    await writeFile(join(dir, "broken.json"), "{not json");
  });
  after(async () => rm(dir, { recursive: true, force: true }));

  it("says local compute is not available without a discovery directory", async () => {
    const { data } = await callLocal(null, "compute", { model: "chair.gh", parameters: {}, target: "local" }, { env: {}, discovery: new DirectoryDiscovery(undefined) });
    assert.equal(data["local_compute"], "not available");
  });

  it("parses discovery files and rejects other hosts and ports", () => {
    assert.equal(parseDiscoveryFile({ port: 8123, ticket: "t-123456", host: "10.0.0.5" }, "a.json"), null);
    assert.equal(parseDiscoveryFile({ port: 80, ticket: "t-123456" }, "a.json"), null);
    assert.equal(parseDiscoveryFile({ port: 8123 }, "a.json"), null);
    assert.deepEqual(parseDiscoveryFile({ port: 8123, ticket: "t-123456", document_path: "/x/y/chair.gh" }, "a.json"), {
      id: "a", name: "chair.gh", port: 8123, documentPath: "/x/y/chair.gh", ticket: "t-123456",
    });
  });

  it("computes on 127.0.0.1 without an account and never returns the ticket", async () => {
    const mock = new MockFetch()
      .on("POST", /^http:\/\/127\.0\.0\.1:8123\/api\/v2\/ticket\/[^/]+$/, { body: sessionResponse("local-s") })
      .on("PUT", /^http:\/\/127\.0\.0\.1:8123\/api\/v2\/session\/local-s\/output$/, { body: { outputs: { "o-price": { id: "o-price", version: "v", content: [{ format: "data", data: 7 }] } } } })
      .on("POST", /\/close$/, { body: {} });
    const { data } = await callLocal(mock, "compute", { model: "chair.gh", parameters: { Width: 300 }, target: "local" }, { env: {}, discovery: new DirectoryDiscovery(dir) });
    assert.equal(data["target"], "local");
    assert.equal(data["credits"], "none (local compute)");
    assert.deepEqual(data["document"], { id: "doc-a", name: "chair.gh", port: 8123, document_path: "C:\\Models\\chair.gh" });
    assert.ok(mock.calls.every((c) => c.url.startsWith("http://127.0.0.1:8123/")));
    assert.ok(mock.calls.every((c) => c.headers["Authorization"] === undefined));
  });

  it("redacts the ticket from local errors", async () => {
    const mock = new MockFetch().on("POST", /\/api\/v2\/ticket\//, { status: 409, body: { error: "SdErrorGenericClient", message: `ticket ${RUN_TICKET} closed` } });
    const { data } = await callLocal(mock, "get_model_interface", { model: "doc-a", target: "local" }, { env: {}, discovery: new DirectoryDiscovery(dir) });
    assert.equal((data["error"] as Record<string, unknown>)["status"], 409);
  });
});
