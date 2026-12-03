import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { main as routing } from "../src/claude.ts";
import { runBatch } from "../src/claude-tasks.ts";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { isLive, loadTaskCases, setupOf, taskCases, writeTaskCases } from "../src/tasks.ts";
import { notConnected } from "../../../servers/shapediver-mcp/src/results.ts";
import { buildToolMocks, bundledServer, connectedFallbacks, listServerTools, MOCK_SERVER, notConnectedAnswer, TOOLS_FILE, writeToolMocks } from "../src/tool-mocks.ts";

const HAS_BUNDLE = existsSync(bundledServer());
const NO_BUNDLE = HAS_BUNDLE ? false : "run npm run build:server first";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "sd-tool-mocks-"));
}

/** A fake stdio MCP server: answers initialize and tools/list, and records which key variables it received. */
function fakeServer(dir: string, tools: unknown[]): string {
  const file = join(dir, "fake-server.mjs");
  writeFileSync(
    file,
    `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const names = Object.keys(process.env).filter((name) => /^(SHAPEDIVER_|CLAUDE_PLUGIN_OPTION_)/i.test(name));
appendFileSync(process.env.FAKE_LOG, names.join(",") + "\\n");
const lines = createInterface({ input: process.stdin });
for await (const line of lines) {
  const message = JSON.parse(line);
  if (message.method === "initialize") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } } }) + "\\n");
  if (message.method === "tools/list") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: ${JSON.stringify(tools)} } }) + "\\n");
}
`,
  );
  return file;
}

const FAKE_TOOLS = [
  { name: "whoami", description: "Who am I", inputSchema: { type: "object", properties: {} } },
  { name: "list_models", description: "List models", inputSchema: { type: "object", properties: { limit: { type: "number" } } } },
];

test("the tools/list answer comes from the server, which starts without any key variable", async () => {
  const dir = tempDir();
  const log = join(dir, "env.log");
  try {
    const server = fakeServer(dir, FAKE_TOOLS);
    const env = { ...process.env, FAKE_LOG: log, SHAPEDIVER_ACCESS_KEY_ID: "dummy-not-a-key", SHAPEDIVER_ACCESS_KEY_SECRET: "dummy-not-a-key", CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET: "dummy-not-a-key" };
    const answer = await listServerTools(server, env);
    assert.deepEqual(answer, { tools: FAKE_TOOLS });
    assert.equal(readFileSync(log, "utf8"), "\n", "a key variable reached the server");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing bundle, a silent exit and an empty tool list are errors", async () => {
  const dir = tempDir();
  try {
    await assert.rejects(listServerTools(join(dir, "nope.mjs")), /npm run build:server/);
    const quiet = join(dir, "quiet.mjs");
    writeFileSync(quiet, "process.exit(3);\n");
    await assert.rejects(listServerTools(quiet), /exited \(3\)/);
    await assert.rejects(listServerTools(fakeServer(dir, []), { ...process.env, FAKE_LOG: join(dir, "log") }), /no tools/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the mock answer is the server's own not-connected result", () => {
  const answer = JSON.parse(notConnectedAnswer()) as Record<string, unknown>;
  assert.deepEqual(answer, notConnected("credentials_absent").data);
  assert.equal(answer.connected, false);
  assert.match(String(answer.message), /not connected in this client/);
});

test("every listed tool gets a mock file, and the tools list is saved beside them", async () => {
  const dir = tempDir();
  const log = join(dir, "env.log");
  try {
    const mocks = await buildToolMocks(fakeServer(dir, FAKE_TOOLS), { ...process.env, FAKE_LOG: log });
    const folder = writeToolMocks(join(dir, "evals"), mocks);
    assert.equal(folder, join(dir, "evals", "mocks", MOCK_SERVER));
    assert.deepEqual(readdirSync(folder).sort(), [TOOLS_FILE, "list_models.md", "whoami.md"]);
    assert.deepEqual(JSON.parse(readFileSync(join(folder, TOOLS_FILE), "utf8")), { tools: FAKE_TOOLS });
    for (const tool of ["whoami", "list_models"]) assert.equal(readFileSync(join(folder, `${tool}.md`), "utf8"), notConnectedAnswer());
    assert.throws(() => writeToolMocks(join(dir, "evals2"), { tools: { tools: [{ name: "../x" }] }, answers: new Map([["../x", "a"]]) }), /cannot name a mock file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the bundled server lists its tools, none for local compute, and each gets a mock", { skip: NO_BUNDLE }, async () => {
  const { tools } = await listServerTools();
  assert.ok(tools.length >= 13, `only ${tools.length} tools listed`);
  for (const tool of tools) {
    assert.match(tool.name, /^[A-Za-z0-9_-]+$/);
    assert.equal(typeof tool.description, "string");
    assert.ok(tool.inputSchema !== undefined, `${tool.name} has no input schema`);
    assert.ok(!("target" in ((tool.inputSchema as { properties?: object }).properties ?? {})), `${tool.name} still has a target input (D21)`);
  }
  const mocks = await buildToolMocks();
  assert.deepEqual([...mocks.answers.keys()].sort(), tools.map((tool) => tool.name).sort());
});

/** A fake `claude` that copies the eval dir's mocks folder out of the plugin it is given and writes no report. */
function withFakeClaude<T>(run: (log: string) => T): T {
  const dir = tempDir();
  const bin = join(dir, "claude");
  writeFileSync(bin, `#!/bin/sh\ncp -R "$3/evals/mocks" "$FAKE_CLAUDE_LOG/" 2>/dev/null\nexit 0\n`);
  chmodSync(bin, 0o755);
  const log = join(dir, "log");
  mkdirSync(log);
  const saved = { PATH: process.env.PATH, log: process.env.FAKE_CLAUDE_LOG };
  process.env.PATH = `${dir}:${process.env.PATH}`;
  process.env.FAKE_CLAUDE_LOG = log;
  const restore = (): void => {
    process.env.PATH = saved.PATH;
    if (saved.log === undefined) delete process.env.FAKE_CLAUDE_LOG;
    else process.env.FAKE_CLAUDE_LOG = saved.log;
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    const result = run(log);
    if (result instanceof Promise) return result.finally(restore) as T;
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

function copiedTools(log: string): string[] {
  const folder = join(log, "mocks", MOCK_SERVER);
  return existsSync(folder) ? readdirSync(folder).sort() : [];
}

test("the routing runner puts the tools list and the mocks into its eval dir", { skip: NO_BUNDLE }, async () => {
  await withFakeClaude(async (log) => {
    const quiet = console.error;
    console.error = () => {};
    try {
      assert.equal(await routing(["--limit", "1"]), 2);
    } finally {
      console.error = quiet;
    }
    const files = copiedTools(log);
    assert.ok(files.includes(TOOLS_FILE) && files.includes("whoami.md") && files.includes("list_models.md"), `mocks seen by claude: ${files.join(", ")}`);
  });
});

test("the task runner puts them into the eval dir of an offline batch, and none into a live batch", { skip: NO_BUNDLE }, async () => {
  const mocks = await buildToolMocks();
  const [taskCase] = loadTaskCases(REPO_ROOT).filter((item) => item.skill === "shapediver-models");
  assert.ok(taskCase !== undefined);
  const options = { pluginSource: join(REPO_ROOT, PLUGIN_DIR), runs: 1, budget: 1, baseline: false, model: undefined, judgeModel: undefined, concurrency: undefined, keepTemp: false };
  const quiet = console.error;
  console.error = () => {};
  try {
    withFakeClaude((log) => {
      assert.match(String(runBatch([taskCase], { ...options, toolMocks: mocks })), /wrote no report/);
      assert.deepEqual(copiedTools(log), [TOOLS_FILE, ...Array.from(mocks.answers.keys(), (name) => `${name}.md`)].sort());
    });
    withFakeClaude((log) => {
      assert.match(String(runBatch([taskCase], { ...options, rhino: { command: "unused", args: [] } })), /wrote no report/);
      assert.deepEqual(copiedTools(log), []);
    });
  } finally {
    console.error = quiet;
  }
});

const MOCK_CASE = {
  id: 1,
  name: "List models",
  prompt: "List my models",
  expected_output: "A table",
  assertions: ["Lists models"],
  files: [],
  setup: "shapediver-tools",
  mocks: { list_models: { models: [{ slug: "fake-chair" }], next_offset: null } },
};

test("a shapediver-tools case lists per-tool answers, runs offline, and writes them into its own folder", () => {
  const [taskCase] = taskCases("shapediver-models", { skill_name: "shapediver-models", evals: [MOCK_CASE] });
  assert.ok(taskCase !== undefined);
  assert.equal(setupOf(taskCase), "shapediver-tools");
  assert.equal(isLive(taskCase), false);
  assert.deepEqual(taskCase.mocks, { list_models: `${JSON.stringify(MOCK_CASE.mocks.list_models)}\n` });
  const dir = tempDir();
  try {
    writeTaskCases(dir, [taskCase], { runs: 1 });
    const folder = join(dir, taskCase.id, "mocks", MOCK_SERVER);
    // The case's own answer, and for every other tool the connected fallback (an unknown model, an empty list).
    assert.deepEqual(readdirSync(folder).sort(), [...new Set([...connectedFallbacks().keys(), "list_models"])].sort().map((tool) => `${tool}.md`));
    assert.deepEqual(JSON.parse(readFileSync(join(folder, "list_models.md"), "utf8")), MOCK_CASE.mocks.list_models);
    const unknown = JSON.parse(readFileSync(join(folder, "get_model.md"), "utf8")) as { error: { kind: string; status: number } };
    assert.deepEqual([unknown.error.kind, unknown.error.status], ["api", 404]);
    // A case without mocks writes none of its own: the eval-wide answers apply.
    const [plain] = taskCases("shapediver-models", { evals: [{ ...MOCK_CASE, mocks: undefined }] });
    writeTaskCases(dir, [{ ...plain!, id: "plain" }], { runs: 1 });
    assert.equal(existsSync(join(dir, "plain", "mocks")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mocks must go with the shapediver-tools setup and name tools with JSON answers", () => {
  const load = (change: Record<string, unknown>): unknown => taskCases("shapediver-models", { evals: [{ ...MOCK_CASE, ...change }] });
  assert.throws(() => load({ setup: undefined }), /mocks go with setup "shapediver-tools"/);
  assert.throws(() => load({ mocks: [] }), /mocks must be an object/);
  assert.throws(() => load({ mocks: { "../x": {} } }), /not a tool name/);
  assert.throws(() => load({ mocks: { list_models: "text" } }), /must be a JSON object or array/);
  assert.throws(() => load({ setup: "bogus" }), /setup must be one of/);
});

const ACT_SKILLS = ["shapediver-models", "shapediver-model-insights"];
/** Cases that assume no connected account: the eval-wide "not connected" answer is what they need. */
const NOT_CONNECTED_CASES = ["task-shapediver-models-002-not-connected-explains-access", "task-shapediver-model-insights-007-not-connected-no-code"];

test("the 14 act-skill cases run with tool mocks, none holds pasted tool answers, and the fake data stays fake", { skip: NO_BUNDLE }, async () => {
  const cases = loadTaskCases(REPO_ROOT).filter((item) => ACT_SKILLS.includes(item.skill));
  assert.equal(cases.length, 14);
  const known = new Set((await listServerTools()).tools.map((tool) => tool.name));
  for (const item of cases) {
    assert.equal(setupOf(item), "shapediver-tools", `${item.id}: setup`);
    assert.doesNotMatch(item.prompt, /\(The (ShapeDiver tools|computation stats)|\(Computation stats/, `${item.id}: a tool answer is pasted into the prompt`);
    const mocks = item.mocks ?? {};
    if (NOT_CONNECTED_CASES.includes(item.id)) assert.deepEqual(Object.keys(mocks), [], `${item.id}: assumes not connected, so it needs no mocks`);
    else assert.ok("whoami" in mocks, `${item.id}: a connected case answers whoami as connected`);
    for (const [tool, answer] of Object.entries(mocks)) {
      assert.ok(known.has(tool), `${item.id}: ${tool} is not a tool of the server`);
      assert.doesNotMatch(answer, /shapediver\.com|Bearer |ticket|jwt|secret/i, `${item.id}: ${tool} mentions a real host or a credential word`);
    }
    if (!NOT_CONNECTED_CASES.includes(item.id)) assert.equal((JSON.parse(mocks.whoami ?? "{}") as { connected?: boolean }).connected, true, `${item.id}: whoami`);
  }
});

test("the connected fallbacks are the server's own not-found error and empty results, never \"not connected\"", () => {
  const fallbacks = connectedFallbacks();
  const notFound = fallbacks.get("get_model") ?? "";
  const parsed = JSON.parse(notFound) as { error: { kind: string; status: number; message: string; hint: string } };
  assert.equal(parsed.error.kind, "api");
  assert.equal(parsed.error.status, 404);
  assert.match(parsed.error.hint, /^Not found: check the id or slug/);
  for (const tool of ["get_model_interface", "compute", "export", "list_saved_states", "get_embed_links", "get_computation_stats", "export_computation_log", "get_session_analytics"]) assert.equal(fallbacks.get(tool), notFound, tool);
  assert.deepEqual(JSON.parse(fallbacks.get("list_models") ?? ""), { models: [], next_offset: null });
  assert.deepEqual(JSON.parse(fallbacks.get("list_notifications") ?? ""), { notifications: { items: [], total: 0, truncated: false }, complete: true });
  assert.equal((JSON.parse(fallbacks.get("get_credit_usage") ?? "") as { total_credits: number }).total_credits, 0);
  assert.equal(fallbacks.has("whoami"), false);
  for (const [tool, answer] of fallbacks) assert.doesNotMatch(answer, /not connected|credentials_absent|"connected":false/i, tool);
});

test("a connected case answers every server tool as a connected account would; a not-connected case keeps the eval-wide answer", { skip: NO_BUNDLE }, async () => {
  const known = (await listServerTools()).tools.map((tool) => tool.name);
  assert.deepEqual(known.filter((tool) => tool !== "whoami" && !connectedFallbacks().has(tool)), [], "a new server tool needs a connected fallback in tool-mocks.ts");
  const cases = loadTaskCases(REPO_ROOT).filter((item) => ACT_SKILLS.includes(item.skill));
  const dir = tempDir();
  try {
    writeTaskCases(dir, cases, { runs: 1 });
    for (const item of cases) {
      const folder = join(dir, item.id, "mocks", MOCK_SERVER);
      if (NOT_CONNECTED_CASES.includes(item.id)) {
        assert.equal(existsSync(folder), false, `${item.id}: no mocks of its own`);
        continue;
      }
      const files = readdirSync(folder).sort();
      assert.deepEqual(files, known.map((tool) => `${tool}.md`).sort(), `${item.id}: every tool answers`);
      for (const file of files) assert.doesNotMatch(readFileSync(join(folder, file), "utf8"), /"connected":false|credentials_absent/, `${item.id}: ${file} says not connected next to a whoami that says connected`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a connected case gives every model one id, one title and one guid, the same across the cases", () => {
  const seen = new Map<string, { id?: unknown; title?: unknown; guid?: unknown; case: string }>();
  const visit = (value: unknown, where: string): void => {
    if (Array.isArray(value)) return value.forEach((item) => visit(item, where));
    if (typeof value !== "object" || value === null) return;
    const object = value as Record<string, unknown>;
    if (typeof object.slug === "string" && typeof object.id === "string") {
      const first = seen.get(object.slug);
      if (first === undefined) seen.set(object.slug, { id: object.id, title: object.title, guid: object.guid, case: where });
      else {
        assert.equal(object.id, first.id, `${object.slug}: id differs between ${where} and ${first.case}`);
        if (object.title !== undefined && first.title !== undefined) assert.equal(object.title, first.title, `${object.slug}: title differs between ${where} and ${first.case}`);
        if (object.guid !== undefined && first.guid !== undefined) assert.equal(object.guid, first.guid, `${object.slug}: guid differs between ${where} and ${first.case}`);
        if (first.title === undefined && object.title !== undefined) first.title = object.title;
        if (first.guid === undefined && object.guid !== undefined) first.guid = object.guid;
      }
    }
    for (const item of Object.values(object)) visit(item, where);
  };
  for (const item of loadTaskCases(REPO_ROOT).filter((taskCase) => ACT_SKILLS.includes(taskCase.skill))) {
    for (const answer of Object.values(item.mocks ?? {})) visit(JSON.parse(answer), item.id);
  }
  // The models of the cases are all there: a slug that two cases use is one model.
  for (const slug of ["chair-v2", "shelf-pro", "kitchen-island", "terrace-planner", "sofa-config", "lamp-studio", "bench-builder", "stand-main", "stand-parts"]) assert.ok(seen.has(slug), slug);
});
