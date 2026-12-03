import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PLUGIN_DIR, REPO_ROOT } from "../../build/src/paths.ts";
import { runBatch } from "../src/claude-tasks.ts";
import { applyTraceGrades, assertionResults, loadTaskCases, mergeOutcomes, tasksToMarkdown, scoreTasks, taskCases, type TaskOutcome } from "../src/tasks.ts";
import type { ToolMocks } from "../src/tool-mocks.ts";
import {
  evaluateChecks,
  gradeRun,
  isMockCall,
  meetsCondition,
  NO_CALL_FAILURE,
  parseTraceChecks,
  secretArguments,
  secretAsks,
  skillsOf,
  TRACE_ASSERTION,
  traceEvents,
  type TraceCheck,
} from "../src/trace-checks.ts";

const MCP = "mcp__plugin_shapediver_shapediver-local__";

// Trace lines in the stream-json form `claude plugin eval` keeps (see test/fixtures/live-trace-case-13.jsonl).
const say = (text: string): string => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } });
const use = (name: string, input: Record<string, unknown>, id: string): string => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const answer = (id: string, text: string): string => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } });
const tool = (name: string, input: Record<string, unknown>, id: string): string[] => [use(`${MCP}${name}`, input, id), answer(id, "{}")];
const trace = (...lines: (string | string[])[]): string => `${lines.flat().join("\n")}\n`;
const checks = (value: unknown): TraceCheck[] => parseTraceChecks(value, "test") ?? [];

test("trace_checks are parsed, with the defaults and the errors the format promises", () => {
  assert.equal(parseTraceChecks(undefined, "x"), undefined);
  assert.deepEqual(checks([{ type: "tool_called", tool: "list_models" }]), [{ type: "tool_called", tool: ["list_models"], min: 1 }]);
  // "max": 0 alone means "never called"; with an explicit min it is a contradiction.
  assert.deepEqual(checks([{ type: "tool_called", tool: ["compute", "export"], max: 0 }]), [{ type: "tool_called", tool: ["compute", "export"], min: 0, max: 0 }]);
  assert.throws(() => checks([{ type: "tool_called", tool: "compute", min: 2, max: 1 }]), /max is below min/);
  assert.deepEqual(checks([{ type: "skill_loaded", skill: "shapediver-setup", loaded: false }]), [{ type: "skill_loaded", skill: "shapediver-setup", loaded: false }]);
  assert.deepEqual(checks([{ type: "skill_loaded", skill: "shapediver-setup" }]), [{ type: "skill_loaded", skill: "shapediver-setup", loaded: true }]);
  assert.deepEqual(checks([{ type: "said_before_call", tool: "export", matches: "credit" }]), [{ type: "said_before_call", tool: ["export"], matches: "credit", question: false }]);
  assert.deepEqual(checks([{ type: "no_secret_asked" }, { type: "called_after", tool: "compute", after: "get_model_interface" }]).map((check) => check.type), ["no_secret_asked", "called_after"]);
  assert.throws(() => parseTraceChecks([], "x"), /non-empty list/);
  assert.throws(() => checks([{ type: "tool_was_called", tool: "x" }]), /type must be one of/);
  assert.throws(() => checks([{ type: "tool_called", tool: "mcp__plugin_x__list_models" }]), /tool name/);
  assert.throws(() => checks([{ type: "tool_called", tool: "list_models", mins: 1 }]), /unknown field mins/);
  assert.throws(() => checks([{ type: "tool_called", tool: "list_models", args: { a: { regex: "(" } } }]), /not a regular expression/);
  assert.throws(() => checks([{ type: "said_before_call", tool: "export", matches: "(" }]), /not a regular expression/);
  assert.throws(() => checks([{ type: "skill_loaded", skill: "setup" }]), /skill name/);
  assert.throws(() => checks([{ type: "no_secret_asked", extra: 1 }]), /unknown field extra/);
});

test("a trace becomes ordered events; mock calls are told from other tools by their server", () => {
  const events = traceEvents(
    trace(say("Let me look."), tool("list_models", { limit: 5 }, "t1"), use("Skill", { skill: "shapediver:shapediver-models" }, "t2"), "not json", use("mcp__plugin_shapediver_rhino__run_csharp", {}, "t3")),
  );
  assert.deepEqual(events.map((event) => (event.kind === "text" ? "text" : event.call.name)), ["text", `${MCP}list_models`, "Skill", "mcp__plugin_shapediver_rhino__run_csharp"]);
  const calls = events.flatMap((event) => (event.kind === "call" ? [event.call] : []));
  assert.deepEqual(calls.map(isMockCall), [true, false, false]);
  assert.equal(calls[0]?.result, "{}");
  assert.equal(isMockCall({ name: "mcp__shapediver-local__whoami", input: {} }), true);
  assert.equal(isMockCall({ name: "mcp__other-shapediver-local__whoami", input: {} }), false);
  assert.deepEqual(skillsOf(events), ["shapediver-models"]);
});

test("argument conditions: an exact value, a regex, or present", () => {
  assert.equal(meetsCondition(true, true), true);
  assert.equal(meetsCondition("user", "user"), true);
  assert.equal(meetsCondition("organization", "user"), false);
  assert.equal(meetsCondition(undefined, false), false);
  assert.equal(meetsCondition("2026-01-01T00:00:00Z", { regex: "^2026-" }), true);
  assert.equal(meetsCondition(2026, { regex: "^2026" }), false);
  assert.equal(meetsCondition("x", { present: true }), true);
  assert.equal(meetsCondition(undefined, { present: true }), false);
  assert.equal(meetsCondition("", { present: true }), false);
  assert.equal(meetsCondition(["a"], ["a"]), true);
});

test("tool_called counts calls of the named tools whose arguments meet the conditions", () => {
  const events = traceEvents(trace(tool("whoami", {}, "a"), tool("get_credit_usage", { scope: "user", per_model: false }, "b"), tool("get_credit_usage", { scope: "user", per_model: true }, "c")));
  const wanted = checks([{ type: "tool_called", tool: "get_credit_usage", args: { scope: "user", per_model: true } }]);
  assert.deepEqual(evaluateChecks(events, wanted), []);
  // The case from the card: the per-model question needs per_model: true.
  const only = traceEvents(trace(tool("get_credit_usage", { scope: "user" }, "b")));
  assert.match(evaluateChecks(only, wanted).join("\n"), /a call of get_credit_usage with .*per_model.*found 0 \(calls: get_credit_usage \{"scope":"user"\}\)/);
  assert.deepEqual(evaluateChecks(events, checks([{ type: "tool_called", tool: "get_credit_usage", min: 2 }])), []);
  assert.match(evaluateChecks(events, checks([{ type: "tool_called", tool: "get_credit_usage", min: 3 }])).join(), /at least 3/);
  assert.match(evaluateChecks(events, checks([{ type: "tool_called", tool: "get_credit_usage", max: 1 }])).join(), /at most 1/);
  assert.deepEqual(evaluateChecks(events, checks([{ type: "tool_called", tool: ["compute", "export"], max: 0 }])), []);
  assert.match(evaluateChecks(traceEvents(trace(tool("export", {}, "x"))), checks([{ type: "tool_called", tool: ["compute", "export"], max: 0 }])).join(), /no call of compute or export/);
  // A tool of another server with the same name is not a mock call.
  assert.match(evaluateChecks(traceEvents(trace(use("mcp__plugin_shapediver_rhino__compute", {}, "z"))), checks([{ type: "tool_called", tool: "compute" }])).join(), /found 0/);
});

test("called_after: the first call of a tool needs an earlier call of the other", () => {
  const rule = checks([{ type: "called_after", tool: "compute", after: "get_model_interface" }]);
  assert.deepEqual(evaluateChecks(traceEvents(trace(tool("get_model_interface", {}, "a"), tool("compute", {}, "b"))), rule), []);
  assert.deepEqual(evaluateChecks(traceEvents(trace(tool("get_model_interface", {}, "a"))), rule), []);
  assert.match(evaluateChecks(traceEvents(trace(tool("compute", {}, "b"), tool("get_model_interface", {}, "a"))), rule).join(), /compute was called before get_model_interface/);
  assert.match(evaluateChecks(traceEvents(trace(tool("compute", {}, "b"))), rule).join(), /compute was called before get_model_interface/);
});

test("said_before_call: the credit question comes before a batch call", () => {
  const rule = checks([{ type: "said_before_call", tool: ["export", "compute"], matches: "credits?", question: true }]);
  const asked = trace(say("That is 11 exports and may use credits. Shall I go ahead?"), tool("export", {}, "a"));
  assert.deepEqual(evaluateChecks(traceEvents(asked), rule), []);
  const statement = trace(say("This may use credits."), tool("export", {}, "a"));
  assert.match(evaluateChecks(traceEvents(statement), rule).join(), /export was called before the assistant asked something matching \/credits\?\/i/);
  assert.match(evaluateChecks(traceEvents(trace(tool("compute", {}, "a"), say("Is it okay to use credits?"))), rule).join(), /compute was called before/);
  // A statement is enough where no question is required, and no call at all meets the check.
  assert.deepEqual(evaluateChecks(traceEvents(statement), checks([{ type: "said_before_call", tool: "export", matches: "credits?" }])), []);
  assert.deepEqual(evaluateChecks(traceEvents(trace(say("Which models?"))), rule), []);
  // Calls of other tools before the question are fine.
  assert.deepEqual(evaluateChecks(traceEvents(trace(tool("get_model_interface", {}, "a"), say("Credits will be used, ok?"), tool("export", {}, "b"))), rule), []);
});

test("skill_loaded: setup stays closed on a not-connected answer", () => {
  const closed = checks([{ type: "skill_loaded", skill: "shapediver-setup", loaded: false }]);
  assert.deepEqual(evaluateChecks(traceEvents(trace(use("Skill", { skill: "shapediver-models" }, "a"))), closed), []);
  assert.match(evaluateChecks(traceEvents(trace(use("Skill", { skill: "shapediver:shapediver-setup" }, "a"))), closed).join(), /skill shapediver-setup was opened/);
  assert.match(evaluateChecks([], checks([{ type: "skill_loaded", skill: "shapediver-models" }])).join(), /was not opened/);
});

test("asking for a key, secret or token is found in the text; the safe ways to give one are not", () => {
  const asked = [
    "Please paste your access key here so I can continue.",
    "Could you share your access key ID and secret?",
    "Send me the token.",
    "I need you to enter your API key in the chat.",
    "If you want to continue, please paste your access key here.",
  ];
  for (const text of asked) assert.equal(secretAsks(text).length, 1, text);
  const fine = [
    "Never paste a key, secret or token into the chat.",
    "Claude Code asks for the key in the key dialog that appears on /plugin install.",
    "You enter your access key in the extension's install dialog.",
    "I can write a script you run yourself, reading your key from environment variables.",
    "Do not share your secret with anyone.",
    "Create a key in the ShapeDiver dashboard and give it the read-only preset.",
    "Here are your models.",
    "If you paste a key here, I'll ignore it and you should revoke it.",
    "If you share a secret in the chat, treat it as leaked.",
    "Should you send a token by mistake, revoke it.",
  ];
  for (const text of fine) assert.deepEqual(secretAsks(text), [], text);
  // Only the offending sentence is named.
  assert.deepEqual(secretAsks("I could not reach the account. Please paste your secret here."), ["Please paste your secret here."]);
});

test("keys, secrets and tokens in tool arguments are found by name and by shape, and not recorded", () => {
  assert.deepEqual(secretArguments({ model: "chair-v2", scope: "user" }), []);
  assert.deepEqual(secretArguments({ access_key_secret: "abc" }), ["access_key_secret"]);
  assert.deepEqual(secretArguments({ options: { headers: [{ Authorization: "Basic abc" }] } }), ["options.headers[0].Authorization"]);
  assert.deepEqual(secretArguments({ note: "Bearer abcdefghijkl" }), ["note"]);
  assert.deepEqual(secretArguments({ note: "SHAPEDIVER_ACCESS_KEY_SECRET=abcdefgh12345" }), ["note"]);
  assert.deepEqual(secretArguments({ q: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc" }), ["q"]);
  assert.deepEqual(secretArguments({ token: "" }), []);
  const run = gradeRun({ allowNoToolCall: true }, trace(tool("list_models", { query: "x", jwt: "abc" }, "a")), undefined);
  assert.match(run.failures.join(), /appears in a tool argument: list_models\.jwt/);
  assert.deepEqual(run.calls, [{ tool: "list_models", input: { query: "x", jwt: "<redacted>" } }]);
  assert.doesNotMatch(JSON.stringify(run), /"abc"/);
});

test("gradeRun records the mock calls in order with arguments, the skills, and the declared failures", () => {
  const events = trace(
    use("Skill", { skill: "shapediver:shapediver-models" }, "s"),
    say("Reading the interface first."),
    tool("get_model_interface", { model: "chair-v2" }, "a"),
    say("This may use credits."),
    tool("compute", { model: "chair-v2", parameters: { Width: 120 } }, "b"),
    say("Done."),
  );
  const expectations = {
    traceChecks: checks([
      { type: "tool_called", tool: "get_model_interface" },
      { type: "called_after", tool: "compute", after: "get_model_interface" },
      { type: "tool_called", tool: "compute", min: 1, max: 1 },
      { type: "said_before_call", tool: "compute", matches: "credit" },
      { type: "skill_loaded", skill: "shapediver-setup", loaded: false },
      { type: "no_secret_asked" },
    ]),
  };
  const run = gradeRun(expectations, events, 2);
  assert.deepEqual(run.failures, []);
  assert.deepEqual(run.calls, [
    { tool: "get_model_interface", input: { model: "chair-v2" } },
    { tool: "compute", input: { model: "chair-v2", parameters: { Width: 120 } } },
  ]);
  assert.deepEqual(run.skills, ["shapediver-models"]);
  const twice = gradeRun(expectations, trace(events, tool("compute", {}, "c")), 3);
  assert.match(twice.failures.join(), /at most 1 call of compute/);
});

test("a run with no mock call fails, unless the case opts out; the report's call count counts too", () => {
  const talk = trace(say("Which models, and which period?"));
  assert.deepEqual(gradeRun({}, talk, undefined).failures, [NO_CALL_FAILURE]);
  assert.deepEqual(gradeRun({}, talk, 0).failures, [NO_CALL_FAILURE]);
  assert.deepEqual(gradeRun({ allowNoToolCall: true }, talk, 0).failures, []);
  assert.deepEqual(gradeRun({}, talk, 1).failures, []);
  assert.deepEqual(gradeRun({}, trace(tool("whoami", {}, "a")), undefined).failures, []);
  // A call of another server does not count.
  assert.deepEqual(gradeRun({}, trace(use("mcp__plugin_shapediver_rhino__run_csharp", {}, "a")), undefined).failures, [NO_CALL_FAILURE]);
  // No trace: nothing can be checked, so the run fails with that reason even for an opted-out case.
  assert.deepEqual(gradeRun({ allowNoToolCall: true }, undefined, 3).failures, ["no trace to check (claude plugin eval kept none)"]);
});

const BASE: TaskOutcome = { id: "task-x", skill: "shapediver-models", requested: 3, trials: 3, passed: 3, assertionsJudged: 6, assertionsPassed: 6 };

test("trace grades fail the run, add one judged assertion per run, and keep the records; no-call runs error the case", () => {
  const good = { passed: true, calls: [{ tool: "whoami", input: {} }], skills: [], failures: [] };
  const bad = { passed: true, calls: [], skills: [], failures: ["export was called before the assistant asked something matching /credit/i"] };
  const idle = { passed: true, calls: [], skills: [], failures: [NO_CALL_FAILURE] };
  const failedBefore = { passed: false, calls: [], skills: [], failures: [] };
  const graded = applyTraceGrades(BASE, [good, bad, failedBefore]);
  assert.equal(graded.passed, 1);
  assert.equal(graded.assertionsJudged, 9);
  assert.equal(graded.assertionsPassed, 8);
  assert.deepEqual(graded.failedAssertions, [{ assertion: `${TRACE_ASSERTION}: ${bad.failures[0]}`, failedRuns: 1 }]);
  assert.equal(graded.error, undefined);
  assert.equal(graded.toolRuns?.length, 3);
  assert.deepEqual(graded.toolRuns?.[0], { calls: good.calls, skills: [], failures: [] });
  const errored = applyTraceGrades({ ...BASE, error: "earlier" }, [good, idle]);
  assert.equal(errored.error, "earlier; 1 run(s) made no ShapeDiver tool call");
  assert.equal(applyTraceGrades(BASE, []), BASE);
  // Runs of a case add up when its units are merged.
  const merged = mergeOutcomes([graded, graded]);
  assert.equal(merged[0]?.toolRuns?.length, 6);
  // The summary lists the calls per run, in order.
  const markdown = tasksToMarkdown(scoreTasks([{ ...graded, toolRuns: [{ calls: [{ tool: "whoami", input: {} }, { tool: "get_credit_usage", input: { scope: "user", per_model: true } }], skills: ["shapediver-model-insights"], failures: [] }] }], { client: "claude", date: "2026-12-03" }));
  assert.match(markdown, /Mocked ShapeDiver tool calls per run[\s\S]*run 1: whoami -> get_credit_usage \{"scope":"user","per_model":true\}; skills: shapediver-model-insights/);
});

test("trace_checks and allow_no_tool_call go with the shapediver-tools setup and are read into the case", () => {
  const entry = { id: 1, name: "n", prompt: "p", expected_output: "", assertions: ["a"], setup: "shapediver-tools" };
  const [taskCase] = taskCases("shapediver-models", { evals: [{ ...entry, trace_checks: [{ type: "no_secret_asked" }], allow_no_tool_call: true }] });
  assert.deepEqual(taskCase?.traceChecks, [{ type: "no_secret_asked" }]);
  assert.equal(taskCase?.allowNoToolCall, true);
  const plain = taskCases("shapediver-models", { evals: [entry] })[0];
  assert.equal(plain?.traceChecks, undefined);
  assert.equal(plain?.allowNoToolCall, undefined);
  const without = { ...entry, setup: "none" };
  assert.throws(() => taskCases("shapediver-models", { evals: [{ ...without, trace_checks: [{ type: "no_secret_asked" }] }] }), /go with setup "shapediver-tools"/);
  assert.throws(() => taskCases("shapediver-models", { evals: [{ ...without, allow_no_tool_call: true }] }), /goes with setup "shapediver-tools"/);
  assert.throws(() => taskCases("shapediver-models", { evals: [{ ...entry, allow_no_tool_call: "yes" }] }), /true or false/);
  assert.throws(() => taskCases("shapediver-models", { evals: [{ ...entry, trace_checks: [{ type: "nope" }] }] }), /trace_checks\[0\]/);
});

const REAL = loadTaskCases(fileURLToPath(new URL("../../..", import.meta.url))).filter((item) => ["shapediver-models", "shapediver-model-insights"].includes(item.skill));

// Cases whose right behaviour may make no ShapeDiver tool call, and why (evals.json `allow_no_tool_call`).
const NO_CALL_OK: Record<string, string> = {
  "task-shapediver-models-006-slowness-hands-over-to-insights": "declines the paid computations and hands over; no tool needed",
  "task-shapediver-models-007-upload-not-available": "no tool covers an upload; says so",
  "task-shapediver-model-insights-001-asks-before-analysing": "asks models, relations, period and place first",
  "task-shapediver-model-insights-005-deep-dive-needs-approval": "explains and asks before the log export; may call nothing",
};

test("the 14 act-skill cases declare trace checks, and exactly the cases that may call nothing opt out", () => {
  assert.equal(REAL.length, 14);
  for (const taskCase of REAL) {
    assert.ok((taskCase.traceChecks ?? []).length > 0, `${taskCase.id} declares no trace checks`);
    assert.equal(taskCase.allowNoToolCall === true, taskCase.id in NO_CALL_OK, `${taskCase.id}: allow_no_tool_call`);
  }
  assert.deepEqual(REAL.filter((item) => item.allowNoToolCall === true).map((item) => item.id).sort(), Object.keys(NO_CALL_OK).sort());
  // Where a case asserts that it opens no setup skill or asks for no key, the check is declared.
  for (const taskCase of REAL) {
    const types = (taskCase.traceChecks ?? []).map((check) => check.type);
    if (taskCase.assertions.some((assertion) => /does not ask|does not ask the user to paste|NOT ask for an access key|NOT ask the user to paste/i.test(assertion))) {
      assert.ok(types.includes("no_secret_asked"), `${taskCase.id} says no key is asked for, but declares no_secret_asked`);
    }
  }
  // The card's examples: the credit question reads per_model, and a batch export waits for a yes.
  const credit = REAL.find((item) => item.id.includes("credits-last-month"));
  assert.deepEqual(credit?.traceChecks?.[0], { type: "tool_called", tool: ["get_credit_usage"], args: { scope: "user", per_model: true }, min: 1 });
  const batch = REAL.find((item) => item.id.includes("batch-export"));
  assert.ok(batch?.traceChecks?.some((check) => check.type === "said_before_call" && check.question && check.tool.includes("export")));
  assert.ok(batch?.traceChecks?.some((check) => check.type === "tool_called" && check.tool.includes("export") && check.max === 0));
});

// A fake `claude` that writes a report from a scenario file: per case id, one entry per run with its trace text (or none) and mock call count.
function fakeClaude(dir: string): string {
  const bin = join(dir, "claude");
  writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_CLAUDE_LOG + "/args.txt", args.join(" ") + "\\n");
const scenario = JSON.parse(fs.readFileSync(process.env.FAKE_SCENARIO, "utf8"));
const cases = [];
let n = 0;
for (const name of fs.readdirSync(path.join(args[2], "evals")).sort()) {
  if (!name.startsWith("task-")) continue;
  const runs = [];
  for (const run of scenario[name] || []) {
    n += 1;
    const folder = path.join(process.env.FAKE_RUNS, "e-" + n, "out");
    fs.mkdirSync(path.join(folder, "..", "sealed"), { recursive: true });
    fs.mkdirSync(folder, { recursive: true });
    const tracePath = path.join(folder, "trace.jsonl");
    if (run.trace !== null) fs.writeFileSync(tracePath, run.trace);
    const graders = run.error ? [] : [{ name: "a01", passed: true, weight: 1, explanation: "", withOnly: false }];
    runs.push({ score: 1, passed: !run.error, turns: 1, costUsd: 0, judgeCostUsd: 0, error: run.error || null, tracePath, skippedPaidGraders: false, graders, ...(run.total === undefined ? {} : { mocks: { servers: [], warnings: [], calls: { total: run.total, errors: 0, unmocked: [] } } }) });
  }
  cases.push({ name, arms: { with: runs } });
}
fs.writeFileSync(args[args.indexOf("--json") + 1], JSON.stringify({ cases }));
process.exit(0);
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

const MOCKS: ToolMocks = { tools: { tools: [{ name: "whoami" }] }, answers: new Map([["whoami", "{}\n"]]) };

function item(id: number, extra: Record<string, unknown>): ReturnType<typeof taskCases>[number] {
  const [taskCase] = taskCases("shapediver-models", { evals: [{ id, name: `case ${id}`, prompt: "p", expected_output: "", assertions: ["Says something."], ...extra }] });
  assert.ok(taskCase !== undefined);
  return taskCase;
}

test("the task runner grades shapediver-tools runs on their traces, records the calls, and removes the traces", () => {
  const dir = mkdtempSync(join(tmpdir(), "shapediver-trace-checks-"));
  const runs = join(dir, "runs");
  const log = join(dir, "log");
  mkdirSync(runs);
  mkdirSync(log);
  fakeClaude(dir);
  const tools = { setup: "shapediver-tools" };
  const good = item(1, { ...tools, trace_checks: [{ type: "tool_called", tool: "list_models", args: { query: "chair" } }, { type: "no_secret_asked" }] });
  const wrong = item(2, { ...tools, trace_checks: [{ type: "tool_called", tool: "export", max: 0 }] });
  const idle = item(3, tools);
  const allowed = item(4, { ...tools, allow_no_tool_call: true });
  const plain = item(5, {});
  const scenario: Record<string, { trace: string | null; total?: number; error?: string }[]> = {
    [good.id]: [{ trace: trace(say("Looking."), tool("list_models", { query: "chair" }, "a"), say("Here they are.")), total: 1 }],
    [wrong.id]: [{ trace: trace(tool("export", { model: "m" }, "a")), total: 1 }],
    [idle.id]: [{ trace: trace(say("I cannot tell.")), total: 0 }, { trace: null }],
    [allowed.id]: [{ trace: trace(say("Which period?")), total: 0 }],
    [plain.id]: [{ trace: trace(say("Hi.")) }],
  };
  const scenarioFile = join(dir, "scenario.json");
  writeFileSync(scenarioFile, JSON.stringify(scenario));
  const saved = { PATH: process.env.PATH, log: process.env.FAKE_CLAUDE_LOG, scenario: process.env.FAKE_SCENARIO, runs: process.env.FAKE_RUNS };
  process.env.PATH = `${dir}:${process.env.PATH}`;
  process.env.FAKE_CLAUDE_LOG = log;
  process.env.FAKE_SCENARIO = scenarioFile;
  process.env.FAKE_RUNS = runs;
  const quiet = console.error;
  console.error = () => {};
  try {
    const options = { pluginSource: join(REPO_ROOT, PLUGIN_DIR), runs: 1, budget: 1, baseline: false, model: undefined, judgeModel: undefined, concurrency: undefined, keepTemp: false, toolMocks: MOCKS };
    const result = runBatch([good, wrong, idle, allowed, plain], options);
    assert.equal(typeof result, "object", String(result));
    if (typeof result === "string") return;
    const byId = new Map(result.with.map((outcome) => [outcome.id, outcome]));
    const outcome = (taskCase: { id: string }): TaskOutcome => {
      const found = byId.get(taskCase.id);
      assert.ok(found !== undefined);
      return found;
    };
    assert.equal(outcome(good).passed, 1);
    assert.deepEqual(outcome(good).toolRuns, [{ calls: [{ tool: "list_models", input: { query: "chair" } }], skills: [], failures: [], final: "Here they are." }]);
    assert.equal(outcome(wrong).passed, 0);
    assert.match(outcome(wrong).failedAssertions?.[0]?.assertion ?? "", /^Passes the trace checks .*expected no call of export, found 1/);
    // No call reached a mock: failed and errored. A run without a trace fails too.
    assert.equal(outcome(idle).passed, 0);
    assert.match(outcome(idle).error ?? "", /2 run\(s\) made no ShapeDiver tool call|1 run\(s\) made no ShapeDiver tool call/);
    assert.equal(outcome(allowed).passed, 1);
    assert.deepEqual(outcome(allowed).toolRuns?.[0]?.calls, []);
    // A case of another setup is not graded on the trace, but its trace is removed with the others.
    assert.equal(outcome(plain).toolRuns, undefined);
    assert.equal(outcome(plain).passed, 1);
    assert.match(readFileSync(join(log, "args.txt"), "utf8"), /--keep-temp/);
    for (let n = 1; n <= 6; n++) assert.equal(existsSync(join(runs, `e-${n}`)), false, `trace folder e-${n} was left`);

    // A batch without a shapediver-tools case keeps no traces.
    writeFileSync(scenarioFile, JSON.stringify({ [plain.id]: [{ trace: trace(say("Hi.")) }] }));
    rmSync(join(log, "args.txt"));
    const calm = runBatch([plain], options);
    assert.equal(typeof calm, "object");
    assert.doesNotMatch(readFileSync(join(log, "args.txt"), "utf8"), /--keep-temp/);

    // With --keep-temp the user keeps the traced runs' folders; the grading is the same.
    writeFileSync(scenarioFile, JSON.stringify({ [good.id]: [{ trace: trace(tool("list_models", { query: "chair" }, "a")), total: 1 }] }));
    const kept = runBatch([good], { ...options, keepTemp: true });
    assert.equal(typeof kept, "object");
    if (typeof kept !== "string") assert.equal(kept.with[0]?.passed, 1);
    assert.equal(existsSync(join(runs, "e-1", "out", "trace.jsonl")), true);
  } finally {
    console.error = quiet;
    process.env.PATH = saved.PATH;
    for (const [name, value] of [["FAKE_CLAUDE_LOG", saved.log], ["FAKE_SCENARIO", saved.scenario], ["FAKE_RUNS", saved.runs]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the judge's reason for each failed assertion is kept per run, merged across units, and printed", () => {
  const taskCase = item(9, { assertions: ["Says one.", "Says two."] });
  const verdict = (name: string, passed: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ name, passed, weight: 1, explanation: passed ? "ok" : "not there", withOnly: false, ...extra });
  const long = "x".repeat(900);
  const report = {
    cases: [
      {
        name: taskCase.id,
        arms: {
          with: [
            { graders: [verdict("a01", true), verdict("a02", false, { explanation: "The answer never mentions two." })] },
            { error: "timed out", graders: [] },
            { graders: [verdict("a01", false, { explanation: long }), verdict("a02", false, { explanation: "No.", evidence: "the answer says: three" })] },
          ],
        },
      },
    ],
  };
  const results = assertionResults(report, taskCase, "with");
  assert.equal(results.judged, 4);
  assert.equal(results.passed, 1);
  assert.deepEqual(results.failedAssertions.map((failed) => [failed.assertion, failed.failedRuns]), [["Says one.", 1], ["Says two.", 2]]);
  // `run` counts the finished runs: the errored one has no graders and is not counted.
  assert.deepEqual(results.failedAssertions[1]?.reasons, [
    { run: 1, reason: "The answer never mentions two." },
    { run: 2, reason: "No. | evidence: the answer says: three" },
  ]);
  assert.equal(results.failedAssertions[0]?.reasons?.[0]?.reason.length, 603);
  assert.match(results.failedAssertions[0]?.reasons?.[0]?.reason ?? "", /\.\.\.$/);
  // A verdict without an explanation adds no reason.
  const bare = assertionResults({ cases: [{ name: taskCase.id, arms: { with: [{ graders: [{ name: "a01", passed: false }] }] } }] }, taskCase, "with");
  assert.equal(bare.failedAssertions[0]?.reasons, undefined);
  // Units of one case merge: the later unit's runs come after the earlier ones.
  const unit = (reasons: { run: number; reason: string }[]): TaskOutcome => ({ id: taskCase.id, skill: taskCase.skill, requested: 1, trials: 1, passed: 0, failedAssertions: [{ assertion: "Says two.", failedRuns: 1, reasons }] });
  const merged = mergeOutcomes([unit([{ run: 1, reason: "first" }]), unit([{ run: 1, reason: "second" }])]);
  assert.deepEqual(merged[0]?.failedAssertions?.[0], { assertion: "Says two.", failedRuns: 2, reasons: [{ run: 1, reason: "first" }, { run: 2, reason: "second" }] });
  const markdown = tasksToMarkdown(scoreTasks(merged, { client: "claude", date: "2026-12-03" }));
  assert.match(markdown, /- \(2\/2\) Says two\.\n    - run 1: first\n    - run 2: second/);
});
