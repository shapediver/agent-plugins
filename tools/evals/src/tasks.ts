// Task-quality evals: does a skill's guidance lead to a good answer? (M0 plan, WP9)
//
// Cases come from evals/<skill>/evals.json (agentskills.io format: id, name, prompt,
// expected_output, assertions). Each becomes a `claude plugin eval` case with one judge
// (`llm` grader) that passes only when every assertion holds. Routing is not graded here;
// the routing runners do that.
//
// Scoring: pass rate per skill = passed runs / requested runs. A run that errored or is
// missing counts as failed and makes the result FAIL. "Not below the baseline" is checked
// against an earlier summary (`--compare <file>`), for example one produced with
// `--plugin-dir` pointing at the skills as imported from agent-skills.

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { readJsonFile, slug } from "./cases.ts";

export const TASK_GRADER = "assertions";
/** Tools the agent may use: pick and read skills; the answer itself goes into the final message. */
export const TASK_TOOLS = ["Skill", "Read", "Glob", "Grep"] as const;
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

export function taskCriteria(taskCase: TaskCase): string {
  return [
    `The user asked: ${taskCase.prompt}`,
    `A good answer: ${taskCase.expectedOutput}`,
    "PASS only if every one of these assertions holds for the answer; FAIL if any does not:",
    ...taskCase.assertions.map((assertion) => `- ${assertion}`),
  ].join("\n");
}

export function taskYamlObject(taskCase: TaskCase, options: { runs: number; maxTurns?: number; timeoutSeconds?: number }): Record<string, unknown> {
  return {
    schema_version: "1.1",
    name: taskCase.id,
    description: `Task quality: ${taskCase.skill}`,
    tags: ["task", taskCase.skill],
    runs: options.runs,
    execution: {
      prompt: taskCase.prompt,
      allowed_tools: [...TASK_TOOLS],
      max_turns: options.maxTurns ?? 12,
      timeout_seconds: options.timeoutSeconds ?? 600,
    },
    graders: [{ name: TASK_GRADER, type: "llm", criteria: taskCriteria(taskCase), arm: "both" }],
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
}

export interface SkillRate {
  skill: string;
  passed: number;
  requested: number;
  rate: number;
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

function rates(outcomes: readonly TaskOutcome[]): Map<string, { passed: number; requested: number }> {
  const bySkill = new Map<string, { passed: number; requested: number }>();
  for (const outcome of outcomes) {
    const entry = bySkill.get(outcome.skill) ?? { passed: 0, requested: 0 };
    entry.passed += outcome.passed;
    entry.requested += outcome.requested;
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
    .map(([skill, { passed, requested }]): SkillRate => {
      const rate = requested === 0 ? 0 : passed / requested;
      const entry: SkillRate = { skill, passed, requested, rate, pass: true };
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
  lines.push("| Skill | Passed | Requested runs | Pass rate | Without plugin | Baseline | Result |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const skill of summary.skills) {
    lines.push(
      `| ${skill.skill} | ${skill.passed} | ${skill.requested} | ${percent(skill.rate)} | ${percent(skill.withoutRate)} | ${percent(skill.baselineRate)} | ${skill.baselineRate === undefined ? "-" : skill.pass ? "pass" : "FAIL"} |`,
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
  }
  return `${lines.join("\n")}\n`;
}

/** Writes evals/results/<client>-tasks-<date>.json below `root`; returns the path. */
export function writeTaskSummary(root: string, summary: TaskSummary): string {
  const dir = join(root, "evals", "results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${summary.client}-tasks-${summary.date}.json`);
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  return file;
}
