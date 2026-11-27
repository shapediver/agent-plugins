import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseClaudeReport } from "../src/claude-cases.ts";
import { main } from "../src/claude-tasks.ts";
import { writeJson } from "../../build/test/fixtures.ts";
import { loadTaskCases, scoreTasks, TASK_GRADER, type TaskOutcome, taskCases, taskYamlObject, tasksToMarkdown } from "../src/tasks.ts";

const REPO = fileURLToPath(new URL("../../..", import.meta.url));

const DOCUMENT = {
  skill_name: "shapediver-viewer",
  evals: [{ id: 3, name: "Slider commits", prompt: "Add a slider", expected_output: "A slider", assertions: ["Commits on change end.", "Calls customize()."], files: [] }],
};

function outcome(skill: string, passed: number, requested = 1, extra: Partial<TaskOutcome> = {}): TaskOutcome {
  return { id: `task-${skill}-${passed}`, skill, requested, trials: requested, passed, ...extra };
}

test("evals.json entries become task cases with one judge over every assertion", () => {
  const [taskCase] = taskCases("shapediver-viewer", DOCUMENT);
  assert.ok(taskCase !== undefined);
  assert.equal(taskCase.id, "task-shapediver-viewer-003-slider-commits");
  const yaml = taskYamlObject(taskCase, { runs: 2 });
  assert.equal(yaml.schema_version, "1.1");
  assert.equal(yaml.runs, 2);
  const [grader] = yaml.graders as Record<string, unknown>[];
  assert.equal(grader?.name, TASK_GRADER);
  assert.equal(grader?.type, "llm");
  assert.equal(grader?.arm, "both");
  assert.match(String(grader?.criteria), /- Commits on change end\.\n- Calls customize\(\)\./);
  assert.throws(() => taskCases("shapediver-setup", DOCUMENT), /does not match/);
  assert.throws(() => taskCases("shapediver-viewer", { evals: [{ ...DOCUMENT.evals[0], assertions: [] }] }), /assertions/);
  assert.throws(() => taskCases("shapediver-viewer", { evals: [{ ...DOCUMENT.evals[0], files: ["a.gh"] }] }), /not supported/);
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
  assert.match(markdown, /\| b \| 0 \| 1 \| 0\.0% \| - \| 100\.0% \| FAIL \|/);
});

test("the no-plugin arm is read separately", () => {
  const report = {
    cases: [{ name: "t", arms: { with: [{ graders: [{ name: TASK_GRADER, passed: true }] }], without: [{ graders: [{ name: TASK_GRADER, passed: false }] }] } }],
  };
  const names = new Map([["t", [TASK_GRADER]]]);
  assert.equal(parseClaudeReport(report, names, "with").cases.get("t")?.correct, 1);
  assert.equal(parseClaudeReport(report, names, "without").cases.get("t")?.correct, 0);
});

test("eval:tasks:claude prints help and rejects a plugin folder without skills", async () => {
  assert.equal(await main(["--help"]), 0);
  const empty = mkdtempSync(join(tmpdir(), "tasks-test-"));
  writeJson(empty, "plugin.json", {});
  await assert.rejects(main(["--plugin-dir", empty]), /no skills\/ folder/);
});
