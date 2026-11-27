// Task-quality evals: does a skill's guidance lead to a good answer? (M0 plan, WP9)
//
// Cases come from evals/<skill>/evals.json (agentskills.io format: id, name, prompt,
// expected_output, assertions). Each becomes a `claude plugin eval` case with one grader
// per assertion, so a report names the assertions that failed. A run passes only when every
// assertion holds.
//   - "Opens the <skill> skill" assertions become `tool_used` graders on the Skill tool: exact
//     and free.
//   - Every other assertion gets its own judge (`llm` grader) over the final message. The
//     agent cannot write files, so the prompt asks for the complete answer, code included, in
//     the reply. (Judging the whole trace instead cost up to $1 per case: it holds the full
//     text of every skill read.)
//
// Scoring: pass rate per skill = passed runs / requested runs. A run that errored or is
// missing counts as failed and makes the result FAIL. "Not below the baseline" is checked
// against an earlier summary (`--compare <file>`), for example one produced with
// `--plugin-dir` pointing at the skills as imported from agent-skills.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { readJsonFile, slug } from "./cases.ts";
import { skillInputPattern } from "./claude-cases.ts";

/** Tools the agent may use: pick and read skills; the answer goes into the final message. */
export const TASK_TOOLS = ["Skill", "Read", "Glob", "Grep"] as const;
/** Appended to every task prompt, so an agent that wants to save files answers in its reply. */
export const ANSWER_NOTE =
  "\n\n(Note for this test: you cannot write files or run commands here. Put your complete answer, including all code, in your reply.)";
/** "Opens the shapediver-x skill" or "Opens the shapediver-x or shapediver-y skill ...": graded on the Skill tool. */
const OPENS = /^Opens the (shapediver-[a-z-]+(?: or shapediver-[a-z-]+)*) skill\b/;

/** Skills an "Opens the ... skill" assertion names, or undefined for any other assertion. */
export function openedSkills(assertion: string): string[] | undefined {
  const match = OPENS.exec(assertion);
  return match === null ? undefined : (match[1] ?? "").split(" or ");
}
/** Skills whose task cases need a live Rhino with Rhino MCP; skipped unless asked for. */
export const RHINO_SKILLS: ReadonlySet<string> = new Set(["shapediver-appbuilder-grasshopper"]);

export interface TaskCase {
  /** `task-<skill>-<nnn>-<slug of name>`. */
  id: string;
  skill: string;
  prompt: string;
  expectedOutput: string;
  assertions: string[];
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "");
}

/** Converts one skill's evals.json. Throws on malformed entries. */
export function taskCases(skill: string, document: unknown, file = `${skill}/evals.json`): TaskCase[] {
  const root = typeof document === "object" && document !== null ? (document as Record<string, unknown>) : undefined;
  if (root === undefined || !Array.isArray(root.evals)) throw new Error(`${file}: expected an object with an evals array`);
  if (root.skill_name !== undefined && root.skill_name !== skill) throw new Error(`${file}: skill_name ${String(root.skill_name)} does not match ${skill}`);
  return root.evals.map((entry: unknown, index) => {
    const item = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : undefined;
    if (item === undefined) throw new Error(`${file}[${index}]: expected an object`);
    const { id, name, prompt, expected_output: expected, assertions, files } = item;
    if (typeof id !== "number" || !Number.isInteger(id)) throw new Error(`${file}[${index}]: id must be an integer`);
    if (typeof name !== "string" || name.trim() === "") throw new Error(`${file}[${index}]: name must be a non-empty string`);
    if (typeof prompt !== "string" || prompt.trim() === "") throw new Error(`${file}[${index}]: prompt must be a non-empty string`);
    if (typeof expected !== "string") throw new Error(`${file}[${index}]: expected_output must be a string`);
    if (!stringList(assertions) || assertions.length === 0) throw new Error(`${file}[${index}]: assertions must be a non-empty list of strings`);
    if (files !== undefined && !(Array.isArray(files) && files.length === 0)) {
      throw new Error(`${file}[${index}]: input files are not supported by the task runner yet`);
    }
    return { id: `task-${skill}-${String(id).padStart(3, "0")}-${slug(name)}`, skill, prompt, expectedOutput: expected, assertions };
  });
}

/** Loads every evals/<skill>/evals.json below `root`. */
export function loadTaskCases(root: string, options: { withRhino?: boolean } = {}): TaskCase[] {
  const evalsDir = join(root, "evals");
  const cases: TaskCase[] = [];
  for (const entry of readdirSync(evalsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = join(evalsDir, entry.name, "evals.json");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    if (RHINO_SKILLS.has(entry.name) && options.withRhino !== true) continue;
    cases.push(...taskCases(entry.name, readJsonFile(file), file));
  }
  const seen = new Set<string>();
  for (const taskCase of cases) {
    if (seen.has(taskCase.id)) throw new Error(`duplicate task case id ${taskCase.id}`);
    seen.add(taskCase.id);
  }
  return cases;
}

/** Grader name of assertion `index` (0-based): a01, a02, ... */
export function assertionGrader(index: number): string {
  return `a${String(index + 1).padStart(2, "0")}`;
}

export function assertionCriteria(taskCase: TaskCase, index: number): string {
  return [
    `The user asked: ${taskCase.prompt}`,
    `A good answer, for context: ${taskCase.expectedOutput}`,
    "Judge ONLY this one assertion against the assistant's answer:",
    `- ${taskCase.assertions[index]}`,
    "PASS if the assertion holds for the answer; FAIL if it does not.",
  ].join("\n");
}

export function assertionGraderObject(taskCase: TaskCase, index: number): Record<string, unknown> {
  const name = assertionGrader(index);
  const skills = openedSkills(taskCase.assertions[index] ?? "");
  if (skills !== undefined) return { name, type: "tool_used", tool: "Skill", input_match: skillInputPattern(skills), min: 1, arm: "both" };
  return { name, type: "llm", criteria: assertionCriteria(taskCase, index), arm: "both" };
}

export function taskYamlObject(taskCase: TaskCase, options: { runs: number; maxTurns?: number; timeoutSeconds?: number }): Record<string, unknown> {
  return {
    schema_version: "1.1",
    name: taskCase.id,
    description: `Task quality: ${taskCase.skill}`,
    tags: ["task", taskCase.skill],
    runs: options.runs,
    execution: {
      prompt: `${taskCase.prompt}${ANSWER_NOTE}`,
      allowed_tools: [...TASK_TOOLS],
      max_turns: options.maxTurns ?? 12,
      timeout_seconds: options.timeoutSeconds ?? 600,
    },
    graders: taskCase.assertions.map((_, index) => assertionGraderObject(taskCase, index)),
  };
}

export function writeTaskCases(evalDir: string, cases: readonly TaskCase[], options: { runs: number }): void {
  for (const taskCase of cases) {
    const dir = join(evalDir, taskCase.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "case.yaml"), stringify(taskYamlObject(taskCase, options), { lineWidth: 0 }));
  }
}

export interface TaskOutcome {
  id: string;
  skill: string;
  requested: number;
  trials: number;
  passed: number;
  error?: string;
  /** Assertions that failed in at least one finished run, with how many runs failed them. */
  failedAssertions?: { assertion: string; failedRuns: number }[];
  /** Assertion verdicts over the finished runs. */
  assertionsPassed?: number;
  assertionsJudged?: number;
}

export interface SkillRate {
  skill: string;
  passed: number;
  requested: number;
  rate: number;
  /** Share of assertion verdicts that passed, over the finished runs. */
  assertionRate?: number;
  /** Rate of the no-plugin arm, when the run had one. */
  withoutRate?: number;
  /** Rate in the compared summary, when one was given. */
  baselineRate?: number;
  pass: boolean;
}

export interface TaskSummary {
  client: string;
  date: string;
  pass: boolean;
  partial: boolean;
  partialReason?: string;
  costUsd?: number;
  /** Plugin directory the run used, when not the repository's own. */
  pluginDir?: string;
  skills: SkillRate[];
  errored: string[];
  cases: TaskOutcome[];
  withoutCases?: TaskOutcome[];
}

interface Tally {
  passed: number;
  requested: number;
  assertionsPassed: number;
  assertionsJudged: number;
}

function rates(outcomes: readonly TaskOutcome[]): Map<string, Tally> {
  const bySkill = new Map<string, Tally>();
  for (const outcome of outcomes) {
    const entry = bySkill.get(outcome.skill) ?? { passed: 0, requested: 0, assertionsPassed: 0, assertionsJudged: 0 };
    entry.passed += outcome.passed;
    entry.requested += outcome.requested;
    entry.assertionsPassed += outcome.assertionsPassed ?? 0;
    entry.assertionsJudged += outcome.assertionsJudged ?? 0;
    bySkill.set(outcome.skill, entry);
  }
  return bySkill;
}

export function isTaskErrored(outcome: TaskOutcome): boolean {
  return outcome.requested === 0 || outcome.trials < outcome.requested || outcome.error !== undefined;
}

export interface TaskScoreOptions {
  client: string;
  date: string;
  partial?: boolean;
  partialReason?: string;
  costUsd?: number;
  pluginDir?: string;
  without?: readonly TaskOutcome[];
  /** An earlier summary to compare against: every skill must reach at least its rate there. */
  baseline?: TaskSummary;
}

export function scoreTasks(outcomes: readonly TaskOutcome[], options: TaskScoreOptions): TaskSummary {
  const withoutRates = options.without === undefined ? undefined : rates(options.without);
  const baselineRates = new Map(options.baseline?.skills.map((skill) => [skill.skill, skill.rate]));
  const skills = [...rates(outcomes).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([skill, { passed, requested, assertionsPassed, assertionsJudged }]): SkillRate => {
      const rate = requested === 0 ? 0 : passed / requested;
      const entry: SkillRate = { skill, passed, requested, rate, pass: true };
      if (assertionsJudged > 0) entry.assertionRate = assertionsPassed / assertionsJudged;
      const without = withoutRates?.get(skill);
      if (without !== undefined) entry.withoutRate = without.requested === 0 ? 0 : without.passed / without.requested;
      const baseline = baselineRates.get(skill);
      if (baseline !== undefined) {
        entry.baselineRate = baseline;
        entry.pass = rate >= baseline;
      }
      return entry;
    });
  const errored = outcomes.filter(isTaskErrored).map((outcome) => outcome.id);
  const partial = options.partial ?? false;
  const summary: TaskSummary = {
    client: options.client,
    date: options.date,
    pass: !partial && outcomes.length > 0 && errored.length === 0 && skills.every((skill) => skill.pass),
    partial,
    skills,
    errored,
    cases: [...outcomes],
  };
  if (options.partialReason !== undefined) summary.partialReason = options.partialReason;
  if (options.costUsd !== undefined) summary.costUsd = options.costUsd;
  if (options.pluginDir !== undefined) summary.pluginDir = options.pluginDir;
  if (options.without !== undefined) summary.withoutCases = [...options.without];
  return summary;
}

function percent(value: number | undefined): string {
  return value === undefined ? "-" : `${(value * 100).toFixed(1)}%`;
}

export function tasksToMarkdown(summary: TaskSummary): string {
  const lines: string[] = [];
  lines.push(`## Task evals: ${summary.client}, ${summary.date}`);
  lines.push("");
  const partial = summary.partial ? ` (partial: ${summary.partialReason ?? "stopped early"})` : "";
  lines.push(`**${summary.pass ? "PASS" : "FAIL"}**${partial}. Every requested run finished; each skill at least at the compared baseline, when one was given.`);
  if (summary.pluginDir !== undefined) lines.push("", `Plugin: \`${summary.pluginDir}\``);
  if (summary.costUsd !== undefined) lines.push("", `Cost: $${summary.costUsd.toFixed(2)}`);
  lines.push("");
  lines.push("| Skill | Passed | Requested runs | Pass rate | Assertions held | Without plugin | Baseline | Result |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const skill of summary.skills) {
    lines.push(
      `| ${skill.skill} | ${skill.passed} | ${skill.requested} | ${percent(skill.rate)} | ${percent(skill.assertionRate)} | ${percent(skill.withoutRate)} | ${percent(skill.baselineRate)} | ${skill.baselineRate === undefined ? "-" : skill.pass ? "pass" : "FAIL"} |`,
    );
  }
  const failed = summary.cases.filter((outcome) => outcome.passed < outcome.requested || isTaskErrored(outcome));
  if (failed.length > 0) {
    lines.push("", "Failed cases:", "", "| Case | Passed/Finished/Requested | Note |", "| --- | ---: | --- |");
    for (const outcome of failed) {
      const missing = outcome.requested - outcome.trials;
      const note = (outcome.error ?? (missing > 0 ? `${missing} run(s) errored or missing` : "")).replace(/\|/g, "\\|").replace(/\n/g, " ");
      lines.push(`| ${outcome.id} | ${outcome.passed}/${outcome.trials}/${outcome.requested} | ${note} |`);
    }
    const withAssertions = failed.filter((outcome) => (outcome.failedAssertions ?? []).length > 0);
    if (withAssertions.length > 0) {
      lines.push("", "Failed assertions:");
      for (const outcome of withAssertions) {
        lines.push("", `- ${outcome.id}`);
        for (const item of outcome.failedAssertions ?? []) lines.push(`  - (${item.failedRuns}/${outcome.trials}) ${item.assertion}`);
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Assertion verdicts of one case and arm in a `claude plugin eval` report: which assertions
 * failed in how many finished runs, and how many verdicts passed. Runs without grader
 * results (errored, timed out) are left out, and so are graders that were skipped (for
 * example at the cost ceiling): those are counted in `skipped`, never as failed.
 */
export function assertionResults(
  report: unknown,
  taskCase: TaskCase,
  arm: "with" | "without",
): { failedAssertions: { assertion: string; failedRuns: number }[]; passed: number; judged: number; skipped: number } {
  const cases = (report as { cases?: unknown }).cases;
  const entry = Array.isArray(cases) ? cases.find((item) => (item as { name?: unknown }).name === taskCase.id) : undefined;
  const runs = ((entry as { arms?: Record<string, unknown> } | undefined)?.arms?.[arm] ?? []) as unknown[];
  const failedRuns = new Map<number, number>();
  let passed = 0;
  let judged = 0;
  let skipped = 0;
  for (const run of Array.isArray(runs) ? runs : []) {
    const graders = (run as { graders?: unknown }).graders;
    if (!Array.isArray(graders)) continue;
    taskCase.assertions.forEach((_, index) => {
      const verdict = graders.find((grader) => (grader as { name?: unknown }).name === assertionGrader(index)) as
        | { passed?: unknown; scored?: unknown; explanation?: unknown }
        | undefined;
      if (verdict === undefined) return;
      if (verdict.scored === false || /^skipped\b/i.test(String(verdict.explanation ?? ""))) {
        skipped += 1;
        return;
      }
      judged += 1;
      if (verdict.passed === true) passed += 1;
      else failedRuns.set(index, (failedRuns.get(index) ?? 0) + 1);
    });
  }
  const failedAssertions = [...failedRuns.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, count]) => ({ assertion: taskCase.assertions[index] ?? "", failedRuns: count }));
  return { failedAssertions, passed, judged, skipped };
}

/** One progress line per case: result, share of assertions held, error. */
export function progressLine(outcome: TaskOutcome): string {
  const result = isTaskErrored(outcome) ? "ERROR" : outcome.passed === outcome.requested ? "pass " : "fail ";
  const held = outcome.assertionsJudged ? `${outcome.assertionsPassed ?? 0}/${outcome.assertionsJudged} assertions` : "no assertion judged";
  const error = outcome.error === undefined ? "" : `  (${outcome.error.replace(/\s+/g, " ").slice(0, 120)})`;
  return `  ${result} ${outcome.id}  ${held}${error}`;
}

/**
 * Why a finished batch looks structurally broken, or undefined: most of its runs errored, or
 * not a single assertion could be judged. Either way the next batches would fail the same way.
 */
export function brokenBatch(outcomes: readonly TaskOutcome[]): string | undefined {
  if (outcomes.length === 0) return undefined;
  const errored = outcomes.filter(isTaskErrored).length;
  if (errored * 2 > outcomes.length) return `broken batch: ${errored} of ${outcomes.length} cases errored`;
  if (outcomes.every((outcome) => (outcome.assertionsJudged ?? 0) === 0)) return "broken batch: no assertion was judged";
  return undefined;
}

/** Writes evals/results/<client>-tasks-<date>.json below `root`; returns the path. */
export function writeTaskSummary(root: string, summary: TaskSummary): string {
  const dir = join(root, "evals", "results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${summary.client}-tasks-${summary.date}.json`);
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  return file;
}
