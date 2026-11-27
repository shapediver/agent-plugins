import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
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

test("the repository's task cases load, and Grasshopper cases only on request", () => {
  const cases = loadTaskCases(REPO);
  assert.ok(cases.length > 30);
  assert.ok(cases.every((taskCase) => taskCase.skill !== "shapediver-appbuilder-grasshopper"));
  assert.ok(loadTaskCases(REPO, { withRhino: true }).some((taskCase) => taskCase.skill === "shapediver-appbuilder-grasshopper"));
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
