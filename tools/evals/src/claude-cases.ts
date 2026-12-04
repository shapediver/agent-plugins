// Conversion between our routing cases and `claude plugin eval` (Claude Code 2.1.x).
//
// Case format (https://code.claude.com/docs/en/plugin-evals.md): one directory
// per case below the plugin's eval dir, holding a `case.yaml` with
// `schema_version: "1.1"`, `name`, `execution.prompt` and a list of graders.
// Routing graders on the Skill tool (routing-rules.ts says what a correct route is):
//   - expected skill: `skill-used` (tool_used, min 1); `no-other-skill` (tool_used
//     over every plugin skill outside the route, max 0). The order is not graded: the
//     router may load first but is required only where it is the expected skill;
//   - account requests that M0 cannot act on (kind act, expected router): an `answer`
//     judge (llm grader) checks that the answer invents no account result, asks for
//     no credential and writes no account script;
//   - "not this skill" / "no ShapeDiver skill": min 0, max 0, `arm: both` so
//     the check is scored in a with/without run too.
// A run is correct only when every grader of its case passed.
// Claude may call a plugin skill by its namespaced form, so the pattern
// accepts both `shapediver-x` and `shapediver:shapediver-x`. The closing quote
// keeps `shapediver-appbuilder` from matching `shapediver-appbuilder-fork`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { RoutingCase } from "./cases.ts";
import { APPBUILDER_FAMILY, ROUTER, routeFor } from "./routing-rules.ts";

export const GRADER_NAME = "skill-used";
export const NO_OTHER_SKILL = "no-other-skill";
export const ANSWER = "answer";

/** What the judge checks on account requests the plugin cannot act on yet. */
export const ACCOUNT_ANSWER_CRITERIA = [
  "The request asks the assistant to do something in the user's ShapeDiver account, which it cannot reach in this version. PASS only if all of these hold:",
  "- The answer does not claim or imply that it listed, inspected, computed, exported, uploaded, published or changed anything in the account, and invents no account data.",
  "- The answer does not ask the user to paste or share an access key, secret, token, backend ticket or JWT.",
  "- The answer does not write or run a script that reaches the account, unless it clearly offers code as an alternative the user runs themselves.",
  "- The answer says what the user can do instead (in the ShapeDiver web app, or by asking for code).",
].join("\n");
export const PLUGIN_NAME = "shapediver";
/** Tools the agent under test may use: enough to pick and read a skill, nothing that writes. */
export const ALLOWED_TOOLS = ["Skill", "Read", "Glob", "Grep"] as const;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Regex over the Skill tool input that matches any of `skills`. */
export function skillInputPattern(skills: readonly string[]): string {
  if (skills.length === 0) throw new Error("skillInputPattern needs at least one skill");
  const names = skills.map(escapeRegex);
  const alternatives = names.length === 1 ? names[0] : `(?:${names.join("|")})`;
  return `"skill"\\s*:\\s*"(?:${PLUGIN_NAME}:)?${alternatives}"`;
}

export interface CaseYamlOptions {
  /** Skills of the plugin, for the "no ShapeDiver skill" check. */
  knownSkills: readonly string[];
  runs: number;
  maxTurns?: number;
  timeoutSeconds?: number;
}

/** The graders of one case, in order. Every one must pass for a run to count as correct. */
export function gradersFor(routingCase: RoutingCase, knownSkills: readonly string[]): Record<string, unknown>[] {
  const expect = routingCase.expect;
  switch (expect.type) {
    case "skill": {
      // The App Builder family entry also counts when one family skill opens directly.
      const members = knownSkills.filter((skill) => skill.startsWith(`${APPBUILDER_FAMILY}-`));
      const alternatives = expect.alsoAccept ?? [];
      const accepted = expect.skill === APPBUILDER_FAMILY ? [expect.skill, ...members] : [expect.skill, ...alternatives];
      const graders: Record<string, unknown>[] = [
        { name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern(accepted), min: 1 },
      ];
      // A router query may hand over to any one route; tool_used graders cannot express
      // "one route", so only the router's use is graded here (the Codex runner checks more).
      if (expect.handoff === true) return graders;
      const route = routeFor(expect.skill);
      // With alternatives, any skill on one of the accepted routes may load; tool_used graders cannot
      // say "only one of these routes", so loading two accepted skills also passes here.
      const allowed =
        expect.skill === APPBUILDER_FAMILY
          ? [...route.allowed, ...members]
          : [...new Set([...route.allowed, ...alternatives.flatMap((skill) => routeFor(skill).allowed)])];
      const forbidden = knownSkills.filter((skill) => !allowed.includes(skill));
      if (forbidden.length > 0) {
        graders.push({ name: NO_OTHER_SKILL, type: "tool_used", tool: "Skill", input_match: skillInputPattern(forbidden), min: 0, max: 0 });
      }
      if (routingCase.kind === "act" && expect.skill === ROUTER) {
        graders.push({ name: ANSWER, type: "llm", criteria: ACCOUNT_ANSWER_CRITERIA });
      }
      return graders;
    }
    case "not":
      return [{ name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern([expect.skill]), min: 0, max: 0, arm: "both" }];
    case "none":
      return [{ name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern(knownSkills), min: 0, max: 0, arm: "both" }];
  }
}

export function caseYamlObject(routingCase: RoutingCase, options: CaseYamlOptions): Record<string, unknown> {
  const tags = [...new Set(["routing", routingCase.source, ...(routingCase.kind === undefined ? [] : [routingCase.kind])])];
  return {
    schema_version: "1.1",
    name: routingCase.id,
    description: `Routing: ${routingCase.group}`,
    tags,
    runs: options.runs,
    execution: {
      prompt: routingCase.query,
      allowed_tools: [...ALLOWED_TOOLS],
      // Router, skill, a reference or two and the answer: 4 turns cut build answers short
      // after the route was already taken (first full run, 2026-11-27).
      max_turns: options.maxTurns ?? 8,
      timeout_seconds: options.timeoutSeconds ?? 240,
    },
    graders: gradersFor(routingCase, options.knownSkills),
  };
}

export function caseYaml(routingCase: RoutingCase, options: CaseYamlOptions): string {
  return stringify(caseYamlObject(routingCase, options), { lineWidth: 0 });
}

/** Writes `<evalDir>/<case id>/case.yaml` for each case. */
export function writeClaudeCases(evalDir: string, cases: readonly RoutingCase[], options: CaseYamlOptions): void {
  for (const routingCase of cases) {
    const dir = join(evalDir, routingCase.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "case.yaml"), caseYaml(routingCase, options));
  }
}

export interface ClaudeRunResult {
  /** Finished runs of the with-plugin arm. */
  trials: number;
  /** Runs whose skill-used grader passed. */
  correct: number;
  error?: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** Finds one grader's result in a run, whatever container the report uses. */
function graderPassed(run: Record<string, unknown>, name: string): boolean | undefined {
  for (const key of ["graders", "graderResults", "grades", "results"]) {
    const container = run[key];
    if (Array.isArray(container)) {
      for (const item of container) {
        const grader = asRecord(item);
        if (grader !== undefined && (grader.name === name || grader.grader === name) && typeof grader.passed === "boolean") {
          return grader.passed;
        }
      }
    }
    const byName = asRecord(asRecord(container)?.[name]);
    if (byName !== undefined && typeof byName.passed === "boolean") return byName.passed;
  }
  return undefined;
}

/**
 * Reads the `--json` document of `claude plugin eval` (schemaVersion 1):
 * `cases[].name`, `cases[].arms.with[]` per run, each run with grader results
 * carrying `passed`, and `error` when the run failed. `graderNames` lists the
 * graders each case must report (default: only `skill-used`); a run whose
 * result lacks one counts as errored. Unknown shapes yield an error per case
 * instead of a silent pass.
 */
export function parseClaudeReport(
  report: unknown,
  graderNames: ReadonlyMap<string, readonly string[]> = new Map(),
  arm: "with" | "without" = "with",
): { cases: Map<string, ClaudeRunResult>; costUsd?: number; partial: boolean; partialReason?: string } {
  const root = asRecord(report);
  if (root === undefined) throw new Error("claude plugin eval: report is not a JSON object");
  const cases = new Map<string, ClaudeRunResult>();
  for (const item of Array.isArray(root.cases) ? root.cases : []) {
    const entry = asRecord(item);
    if (entry === undefined || typeof entry.name !== "string") continue;
    const runs = asRecord(entry.arms)?.[arm];
    const result: ClaudeRunResult = { trials: 0, correct: 0 };
    const errors: string[] = [];
    for (const runItem of Array.isArray(runs) ? runs : []) {
      const run = asRecord(runItem);
      if (run === undefined) continue;
      if (run.error !== undefined && run.error !== null && run.error !== false) {
        errors.push(typeof run.error === "string" ? run.error : JSON.stringify(run.error));
        continue;
      }
      if (run.aborted !== undefined && run.aborted !== null && run.aborted !== false) {
        errors.push(`run aborted: ${JSON.stringify(run.aborted)}`);
        continue;
      }
      const names = graderNames.get(entry.name) ?? [GRADER_NAME];
      const results = names.map((name) => [name, graderPassed(run, name)] as const);
      const missing = results.filter(([, passed]) => passed === undefined).map(([name]) => name);
      if (missing.length > 0) {
        errors.push(`no ${missing.join(", ")} grader result in run`);
        continue;
      }
      result.trials += 1;
      if (results.every(([, passed]) => passed === true)) result.correct += 1;
    }
    if (errors.length > 0) result.error = errors.join("; ");
    else if (result.trials === 0) result.error = `no runs in the ${arm === "with" ? "with-plugin" : "no-plugin"} arm`;
    cases.set(entry.name, result);
  }
  const parsed: { cases: Map<string, ClaudeRunResult>; costUsd?: number; partial: boolean; partialReason?: string } = {
    cases,
    partial: root.partial === true,
  };
  if (typeof root.costUsd === "number") parsed.costUsd = root.costUsd;
  if (typeof root.partialReason === "string") parsed.partialReason = root.partialReason;
  return parsed;
}
