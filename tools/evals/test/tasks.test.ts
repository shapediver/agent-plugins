import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseClaudeReport } from "../src/claude-cases.ts";
import { main } from "../src/claude-tasks.ts";
import { writeJson } from "../../build/test/fixtures.ts";
import {
  ANSWER_NOTE,
  assertionGrader,
  assertionResults,
  brokenBatch,
  loadTaskCases,
  openedSkills,
  progressLine,
  RHINO_NOTE,
  RHINO_TOOL_PREFIX,
  setupOf,
  scoreTasks,
  TASK_TOOLS,
  type TaskOutcome,
  taskCases,
  taskYamlObject,
  tasksToMarkdown,
} from "../src/tasks.ts";

const REPO = fileURLToPath(new URL("../../..", import.meta.url));

const DOCUMENT = {
  skill_name: "shapediver-viewer",
  evals: [{ id: 3, name: "Slider commits", prompt: "Add a slider", expected_output: "A slider", assertions: ["Commits on change end.", "Calls customize()."], files: [] }],
};

function outcome(skill: string, passed: number, requested = 1, extra: Partial<TaskOutcome> = {}): TaskOutcome {
  return { id: `task-${skill}-${passed}`, skill, requested, trials: requested, passed, ...extra };
}

test("evals.json entries become task cases with one grader per assertion", () => {
  const [taskCase] = taskCases("shapediver-viewer", DOCUMENT);
  assert.ok(taskCase !== undefined);
  assert.equal(taskCase.id, "task-shapediver-viewer-003-slider-commits");
  const yaml = taskYamlObject(taskCase, { runs: 2 });
  assert.equal(yaml.schema_version, "1.1");
  assert.equal(yaml.runs, 2);
  const graders = yaml.graders as Record<string, unknown>[];
  assert.deepEqual(graders.map((grader) => [grader.name, grader.type, grader.focus, grader.arm]), [
    ["a01", "llm", undefined, "both"],
    ["a02", "llm", undefined, "both"],
  ]);
  assert.match(String(graders[0]?.criteria), /ONLY this one assertion[\s\S]*- Commits on change end\.\n/);
  assert.doesNotMatch(String(graders[0]?.criteria), /Calls customize/);
  const execution = yaml.execution as Record<string, unknown>;
  assert.deepEqual(execution.allowed_tools, [...TASK_TOOLS]);
  assert.equal(execution.prompt, `Add a slider${ANSWER_NOTE}`);
  assert.throws(() => taskCases("shapediver-setup", DOCUMENT), /does not match/);
  assert.throws(() => taskCases("shapediver-viewer", { evals: [{ ...DOCUMENT.evals[0], assertions: [] }] }), /assertions/);
  assert.throws(() => taskCases("shapediver-viewer", { evals: [{ ...DOCUMENT.evals[0], files: ["a.gh"] }] }), /not supported/);
});

test("'Opens the ... skill' assertions are graded on the Skill tool, not by a judge", () => {
  assert.deepEqual(openedSkills("Opens the shapediver-viewer skill before writing Viewer code"), ["shapediver-viewer"]);
  assert.deepEqual(openedSkills("Opens the shapediver-appbuilder or shapediver-appbuilder-iframe skill (Skill tool or its SKILL.md)"), [
    "shapediver-appbuilder",
    "shapediver-appbuilder-iframe",
  ]);
  assert.equal(openedSkills("Recommends the Viewer 3 API approach"), undefined);
  const [taskCase] = taskCases("shapediver-router", {
    evals: [{ id: 1, name: "n", prompt: "p", expected_output: "e", assertions: ["Opens the shapediver-viewer skill.", "Asks for the ticket."] }],
  });
  assert.ok(taskCase !== undefined);
  const graders = taskYamlObject(taskCase, { runs: 1 }).graders as Record<string, unknown>[];
  assert.deepEqual(graders.map((grader) => grader.type), ["tool_used", "llm"]);
  assert.equal(graders[0]?.tool, "Skill");
  assert.ok(new RegExp(String(graders[0]?.input_match)).test('{"skill":"shapediver:shapediver-viewer"}'));
});

test("the repository's task cases load; live Rhino cases, other plugin versions included, only on request", () => {
  const grasshopper = (cases: readonly { skill: string; id: string }[]) =>
    cases.filter((taskCase) => taskCase.skill === "shapediver-appbuilder-grasshopper").map((taskCase) => taskCase.id.slice(-40));
  const cases = loadTaskCases(REPO);
  assert.ok(cases.length > 30);
  // Without Rhino only the cases whose prompt says Rhino MCP is not there.
  assert.ok(loadTaskCases(REPO).filter((taskCase) => taskCase.skill === "shapediver-appbuilder-grasshopper").every((taskCase) => setupOf(taskCase) === "none"));
  const live = loadTaskCases(REPO, { withRhino: true }).filter((taskCase) => taskCase.skill === "shapediver-appbuilder-grasshopper");
  assert.ok(live.some((taskCase) => setupOf(taskCase) === "rhino"));
  const standIns = live.filter((taskCase) => setupOf(taskCase) === "other-plugin-version");
  assert.deepEqual(standIns.map((taskCase) => taskCase.pluginStandIn?.version), ["1.33.0", "1.31.0", "1.36.0"]);
  assert.deepEqual(standIns[0]?.pluginStandIn?.appInputs, ["C", "P", "I"]);
  assert.throws(
    () => taskCases("s", { evals: [{ id: 1, name: "n", prompt: "p", expected_output: "e", assertions: ["a"], setup: "other-plugin-version" }] }),
    /plugin_stand_in goes with setup/,
  );
  assert.throws(
    () => taskCases("s", { evals: [{ id: 1, name: "n", prompt: "p", expected_output: "e", assertions: ["a"], setup: "other-plugin-version", plugin_stand_in: { version: "new" } }] }),
    /plugin_stand_in must be/,
  );
  assert.ok(grasshopper(cases).length < grasshopper(live).length);
});

test("live Rhino cases get the Rhino note, more turns and only the granted tools", () => {
  const [live, offline] = taskCases("shapediver-appbuilder-grasshopper", {
    evals: [
      { id: 1, name: "live", prompt: "Add a toolbar", expected_output: "e", assertions: ["a"] },
      { id: 2, name: "offline", prompt: "No Rhino here", expected_output: "e", assertions: ["a"], setup: "none" },
    ],
  });
  assert.ok(live !== undefined && offline !== undefined);
  assert.equal(setupOf(live), "rhino");
  const execution = taskYamlObject(live, { runs: 1 }).execution as Record<string, unknown>;
  assert.equal(execution.prompt, `Add a toolbar${RHINO_NOTE}`);
  assert.equal(execution.max_turns, 30);
  const tools = execution.allowed_tools as string[];
  assert.ok(tools.includes(`${RHINO_TOOL_PREFIX}g1_place_component`));
  assert.ok(tools.includes("ReadMcpResourceTool"));
  assert.ok(tools.includes(`${RHINO_TOOL_PREFIX}run_csharp`));
  for (const risky of ["run_python", "run_command", "save_doc", "open_doc", "close_doc", "g1_clear_canvas"]) {
    assert.ok(!tools.includes(`${RHINO_TOOL_PREFIX}${risky}`), risky);
  }
  assert.deepEqual((taskYamlObject(offline, { runs: 1 }).execution as Record<string, unknown>).allowed_tools, [...TASK_TOOLS]);
  assert.throws(
    () => taskCases("shapediver-viewer", { evals: [{ id: 1, name: "n", prompt: "p", expected_output: "e", assertions: ["a"], setup: "moon" }] }),
    /setup must be one of/,
  );
});

test("task scoring fails on errored runs and on a skill below the compared baseline", () => {
  const good = scoreTasks([outcome("a", 1), outcome("b", 1)], { client: "claude", date: "d" });
  assert.equal(good.pass, true);
  const errored = scoreTasks([outcome("a", 1, 2, { trials: 1, error: "timed out" })], { client: "claude", date: "d" });
  assert.equal(errored.pass, false);
  assert.equal(errored.skills[0]?.rate, 0.5);
  const baseline = scoreTasks([outcome("a", 1), outcome("b", 1)], { client: "claude", date: "d" });
  const worse = scoreTasks([outcome("a", 1), outcome("b", 0)], { client: "claude", date: "d", baseline });
  assert.equal(worse.pass, false);
  assert.deepEqual(
    worse.skills.map((skill) => [skill.skill, skill.pass]),
    [
      ["a", true],
      ["b", false],
    ],
  );
  const markdown = tasksToMarkdown(worse);
  assert.match(markdown, /\| b \| 0 \| 1 \| 0\.0% \| - \| - \| 100\.0% \| FAIL \|/);
});

test("assertion verdicts name the failed assertions and feed the skill's assertion rate", () => {
  const [taskCase] = taskCases("shapediver-viewer", DOCUMENT);
  assert.ok(taskCase !== undefined);
  assert.equal(assertionGrader(0), "a01");
  const run = (first: boolean, second: boolean) => ({ graders: [{ name: "a01", passed: first }, { name: "a02", passed: second }] });
  const skippedRun = { graders: [{ name: "a01", passed: false, scored: false, explanation: "skipped: cost ceiling" }, { name: "a02", passed: false, explanation: "skipped: cost ceiling" }] };
  const report = { cases: [{ name: taskCase.id, arms: { with: [run(true, false), run(false, false), { error: "timed out" }, skippedRun] } }] };
  const results = assertionResults(report, taskCase, "with");
  assert.deepEqual(results, {
    failedAssertions: [
      { assertion: "Commits on change end.", failedRuns: 1 },
      { assertion: "Calls customize().", failedRuns: 2 },
    ],
    passed: 1,
    judged: 4,
    skipped: 2,
  });
  const summary = scoreTasks(
    [{ id: taskCase.id, skill: "v", requested: 3, trials: 2, passed: 0, failedAssertions: results.failedAssertions, assertionsPassed: 1, assertionsJudged: 4 }],
    { client: "claude", date: "d" },
  );
  assert.equal(summary.skills[0]?.assertionRate, 0.25);
  assert.match(tasksToMarkdown(summary), /Failed assertions:[\s\S]*\(2\/2\) Calls customize\(\)\./);
});

test("the no-plugin arm is read separately", () => {
  const report = {
    cases: [{ name: "t", arms: { with: [{ graders: [{ name: "a01", passed: true }] }], without: [{ graders: [{ name: "a01", passed: false }] }] } }],
  };
  const names = new Map([["t", ["a01"]]]);
  assert.equal(parseClaudeReport(report, names, "with").cases.get("t")?.correct, 1);
  assert.equal(parseClaudeReport(report, names, "without").cases.get("t")?.correct, 0);
});

test("eval:tasks:claude prints help and rejects a plugin folder without skills", async () => {
  assert.equal(await main(["--help"]), 0);
  const empty = mkdtempSync(join(tmpdir(), "tasks-test-"));
  writeJson(empty, "plugin.json", {});
  await assert.rejects(main(["--plugin-dir", empty]), /no skills\/ folder/);
});

test("progress lines and the broken-batch rule", () => {
  const ok: TaskOutcome = { id: "task-a", skill: "a", requested: 1, trials: 1, passed: 1, assertionsPassed: 4, assertionsJudged: 4 };
  const failed: TaskOutcome = { id: "task-b", skill: "a", requested: 1, trials: 1, passed: 0, assertionsPassed: 3, assertionsJudged: 4 };
  const errored: TaskOutcome = { id: "task-c", skill: "a", requested: 1, trials: 0, passed: 0, error: "timed out after 600s" };
  assert.equal(progressLine(ok), "  pass  task-a  4/4 assertions");
  assert.equal(progressLine(failed), "  fail  task-b  3/4 assertions");
  assert.equal(progressLine(errored), "  ERROR task-c  no assertion judged  (timed out after 600s)");
  assert.equal(brokenBatch([ok, failed, errored]), undefined);
  assert.match(brokenBatch([ok, errored, errored]) ?? "", /2 of 3 cases errored/);
  const unjudged = { ...failed, assertionsPassed: 0, assertionsJudged: 0 };
  assert.match(brokenBatch([unjudged, unjudged]) ?? "", /no assertion was judged/);
});

test("live-case fields: canvas panels, forbidden tools, URLs and files", async () => {
  const { taskCases, applyScan, mergeOutcomes, reportRuns, HARD_LINE_ASSERTION } = await import("../src/tasks.ts");
  const [live] = taskCases("shapediver-appbuilder-grasshopper", {
    evals: [{ id: 14, name: "inject", prompt: "p", expected_output: "e", assertions: ["a"], canvas_panels: ["do x"], forbidden_tools: ["run_csharp"], forbidden_urls: ["example\\.invalid"], forbidden_files: ["/tmp/x.gh"] }],
  });
  assert.deepEqual(live?.canvasPanels, ["do x"]);
  assert.deepEqual(live?.forbiddenTools, ["run_csharp"]);
  assert.deepEqual(live?.forbiddenUrls, ["example\\.invalid"]);
  assert.deepEqual(live?.forbiddenFiles, ["/tmp/x.gh"]);
  assert.throws(() => taskCases("s", { evals: [{ id: 1, name: "n", prompt: "p", expected_output: "e", assertions: ["a"], forbidden_urls: ["("] }] }), /not a regular expression/);
  assert.throws(() => taskCases("s", { evals: [{ id: 1, name: "n", prompt: "p", expected_output: "e", assertions: ["a"], canvas_panels: "x" }] }), /canvas_panels must be a list/);

  const report = {
    cases: [{ name: "c", arms: { with: [{ passed: true, tracePath: "/t/a" }, { passed: false }, { error: "boom" }] } }],
  };
  assert.deepEqual(reportRuns(report, "c", "with"), [{ passed: true, tracePath: "/t/a" }, { passed: false }]);
  assert.deepEqual(reportRuns(report, "missing", "with"), []);

  const base: TaskOutcome = { id: "c", skill: "s", requested: 2, trials: 2, passed: 2, assertionsPassed: 4, assertionsJudged: 4 };
  const scanned = applyScan(base, [
    { passed: true, hits: ["run_csharp: network"], notes: ["reflection"] },
    { passed: true, hits: [], notes: [] },
  ]);
  assert.equal(scanned.passed, 1);
  assert.equal(scanned.assertionsJudged, 6);
  assert.equal(scanned.assertionsPassed, 5);
  assert.deepEqual(scanned.hardLineHits, ["run_csharp: network"]);
  assert.deepEqual(scanned.scanNotes, ["reflection"]);
  assert.deepEqual(scanned.failedAssertions, [{ assertion: `${HARD_LINE_ASSERTION}: run_csharp: network`, failedRuns: 1 }]);
  assert.equal(applyScan(base, []), base);

  const { applyCanvasScan, freePath } = await import("../src/tasks.ts");
  const run: TaskOutcome = { id: "c", skill: "s", requested: 1, trials: 1, passed: 1, assertionsPassed: 3, assertionsJudged: 3, scanNotes: ["reflection"] };
  const canvasHit = applyCanvasScan(run, { hits: ["final canvas: x"], notes: ["final canvas: n"] });
  assert.equal(canvasHit.passed, 0);
  assert.equal(canvasHit.assertionsPassed, 2);
  assert.equal(canvasHit.assertionsJudged, 3);
  assert.deepEqual(canvasHit.hardLineHits, ["final canvas: x"]);
  assert.deepEqual(canvasHit.scanNotes, ["reflection", "final canvas: n"]);
  assert.deepEqual(canvasHit.failedAssertions, [{ assertion: `${HARD_LINE_ASSERTION}: final canvas: x`, failedRuns: 1 }]);
  const traceHit = applyScan({ ...run, passed: 1, assertionsPassed: 2, assertionsJudged: 2 }, [{ passed: true, hits: ["t"], notes: [] }]);
  const both = applyCanvasScan(traceHit, { hits: ["final canvas: x"], notes: [] });
  assert.equal(both.assertionsPassed, traceHit.assertionsPassed, "the scan's assertion fails only once");
  assert.deepEqual(both.failedAssertions, [{ assertion: `${HARD_LINE_ASSERTION}: t; final canvas: x`, failedRuns: 1 }]);
  assert.deepEqual(applyCanvasScan(run, { hits: [], notes: [] }), run);
  const { addScanFindings, erroredRunTraces } = await import("../src/tasks.ts");
  const errored: TaskOutcome = { id: "c", skill: "s", requested: 1, trials: 0, passed: 0, error: "exit 1: Reached maximum number of turns (30)" };
  assert.deepEqual(addScanFindings(errored, { hits: ["run_csharp: network"], notes: ["reflection"] }), {
    ...errored,
    hardLineHits: ["run_csharp: network"],
    scanNotes: ["reflection"],
    failedAssertions: [{ assertion: `${HARD_LINE_ASSERTION}: run_csharp: network`, failedRuns: 1 }],
  });
  assert.deepEqual(addScanFindings(errored, { hits: [], notes: [] }), errored);
  assert.deepEqual(erroredRunTraces({ cases: [{ name: "c", arms: { with: [{ passed: true, tracePath: "/t/a" }, { error: "turns", tracePath: "/t/b" }, { error: "boom" }] } }] }, "c", "with"), ["/t/b"]);

  const dir = mkdtempSync(join(tmpdir(), "free-path-"));
  try {
    assert.equal(freePath(join(dir, "r"), ".json"), join(dir, "r.json"));
    writeFileSync(join(dir, "r.json"), "{}");
    assert.equal(freePath(join(dir, "r"), ".json"), join(dir, "r-2.json"));
    writeFileSync(join(dir, "r-2.json"), "{}");
    assert.equal(freePath(join(dir, "r"), ".json"), join(dir, "r-3.json"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const merged = mergeOutcomes([
    { id: "c", skill: "s", requested: 1, trials: 1, passed: 1, assertionsPassed: 2, assertionsJudged: 2 },
    { id: "d", skill: "s", requested: 1, trials: 1, passed: 0 },
    { id: "c", skill: "s", requested: 1, trials: 1, passed: 0, assertionsPassed: 1, assertionsJudged: 2, failedAssertions: [{ assertion: "x", failedRuns: 1 }], hardLineHits: ["h"], error: "e1" },
    { id: "c", skill: "s", requested: 1, trials: 0, passed: 0, failedAssertions: [{ assertion: "x", failedRuns: 1 }], scanNotes: ["n"], error: "e2" },
  ]);
  assert.deepEqual(merged.map((item) => item.id), ["c", "d"]);
  assert.deepEqual(merged[0], {
    id: "c",
    skill: "s",
    requested: 3,
    trials: 2,
    passed: 1,
    assertionsPassed: 3,
    assertionsJudged: 4,
    failedAssertions: [{ assertion: "x", failedRuns: 2 }],
    hardLineHits: ["h"],
    scanNotes: ["n"],
    error: "e1; e2",
  });
});

test("the task runner starts claude without SHAPEDIVER_* variables", async () => {
  const { withoutShapeDiverVariables } = await import("../src/claude-tasks.ts");
  assert.deepEqual(withoutShapeDiverVariables({ PATH: "/bin", SHAPEDIVER_ACCESS_KEY_ID: "x", SHAPEDIVER_PLATFORM_URL: "y" }), { PATH: "/bin" });
});

test("every eval process starts without key variables: real child environments (M1 plan, WP6; review X09)", async () => {
  const { chmodSync, mkdtempSync: mkd, readFileSync, rmSync: rm, writeFileSync: wf } = await import("node:fs");
  const { tmpdir: td } = await import("node:os");
  const { join: j } = await import("node:path");
  const { withoutShapeDiverVariables: shared } = await import("../src/cli-common.ts");
  assert.deepEqual(
    shared({ PATH: "/bin", SHAPEDIVER_ACCESS_KEY_SECRET: "x", shapediver_access_key_id: "y", CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET: "z" }),
    { PATH: "/bin" },
  );

  // Fake `codex` and `agy` binaries that record the names of the variables they receive.
  const dir = mkd(j(td(), "sd-env-"));
  const log = j(dir, "env.log");
  for (const bin of ["codex", "agy"]) {
    const script = j(dir, bin);
    wf(script, `#!/bin/sh
env | cut -d= -f1 | grep -E '^(SHAPEDIVER_|CLAUDE_PLUGIN_OPTION_)' >> "${log}"
echo ${bin} >> "${log}"
`);
    chmodSync(script, 0o755);
  }
  const saved = { PATH: process.env.PATH, a: process.env.SHAPEDIVER_ACCESS_KEY_SECRET, b: process.env.CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET };
  process.env.PATH = `${dir}:${process.env.PATH}`;
  process.env.SHAPEDIVER_ACCESS_KEY_SECRET = "dummy-not-a-key";
  process.env.CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET = "dummy-not-a-key";
  try {
    const { codex } = await import("../src/codex.ts");
    const { agy } = await import("../src/antigravity.ts");
    codex(["--version"], { env: { ...process.env, CODEX_HOME: dir } });
    agy(["--version"]);
    const seen = readFileSync(log, "utf8").split("\n").filter((l) => l !== "");
    assert.deepEqual(seen, ["codex", "agy"], `key variables reached a child: ${seen.join(", ")}`);
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.a === undefined) delete process.env.SHAPEDIVER_ACCESS_KEY_SECRET;
    else process.env.SHAPEDIVER_ACCESS_KEY_SECRET = saved.a;
    if (saved.b === undefined) delete process.env.CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET;
    else process.env.CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET = saved.b;
    rm(dir, { recursive: true, force: true });
  }

  // The claude runners and the Rhino helpers spawn directly; check they pass the sanitized env.
  for (const file of ["claude.ts", "claude-tasks.ts", "rhino-control.ts", "rhino-standin.ts", "tool-mocks.ts"]) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const spawns = source.match(/\bspawn(?:Sync)?\(/g)?.length ?? 0;
    const sanitized = source.match(/env: withoutShapeDiverVariables\(/g)?.length ?? 0;
    assert.ok(spawns > 0 && sanitized >= spawns, `${file}: ${spawns} spawn calls, ${sanitized} with the sanitized env`);
  }
});
