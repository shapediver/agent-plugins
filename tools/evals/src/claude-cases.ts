// Conversion between our routing cases and `claude plugin eval` (Claude Code 2.1.x).
//
// Case format (https://code.claude.com/docs/en/plugin-evals.md): one directory
// per case below the plugin's eval dir, holding a `case.yaml` with
// `schema_version: "1.1"`, `name`, `execution.prompt` and a list of graders.
// Routing uses one `tool_used` grader on the Skill tool:
//   - expected skill: the Skill tool input names it at least once (min 1);
//   - "not this skill" / "no ShapeDiver skill": min 0, max 0, `arm: both` so
//     the check is scored in a with/without run too.
// Claude may call a plugin skill by its namespaced form, so the pattern
// accepts both `shapediver-x` and `shapediver:shapediver-x`. The closing quote
// keeps `shapediver-appbuilder` from matching `shapediver-appbuilder-fork`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { RoutingCase } from "./cases.ts";

export const GRADER_NAME = "skill-used";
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

export function caseYamlObject(routingCase: RoutingCase, options: CaseYamlOptions): Record<string, unknown> {
  const expect = routingCase.expect;
  let grader: Record<string, unknown>;
  switch (expect.type) {
    case "skill":
      grader = { name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern([expect.skill]), min: 1 };
      break;
    case "not":
      grader = { name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern([expect.skill]), min: 0, max: 0, arm: "both" };
      break;
    case "none":
      grader = { name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern(options.knownSkills), min: 0, max: 0, arm: "both" };
      break;
  }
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
      max_turns: options.maxTurns ?? 4,
      timeout_seconds: options.timeoutSeconds ?? 240,
    },
    graders: [grader],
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

/** Finds the skill-used grader result in one run, whatever container the report uses. */
function graderPassed(run: Record<string, unknown>): boolean | undefined {
  for (const key of ["graders", "graderResults", "grades", "results"]) {
    const container = run[key];
    if (Array.isArray(container)) {
      for (const item of container) {
        const grader = asRecord(item);
        if (grader !== undefined && (grader.name === GRADER_NAME || grader.grader === GRADER_NAME) && typeof grader.passed === "boolean") {
          return grader.passed;
        }
      }
    }
    const byName = asRecord(asRecord(container)?.[GRADER_NAME]);
    if (byName !== undefined && typeof byName.passed === "boolean") return byName.passed;
  }
  return undefined;
}

/**
 * Reads the `--json` document of `claude plugin eval` (schemaVersion 1):
 * `cases[].name`, `cases[].arms.with[]` per run, each run with grader results
 * carrying `passed`, and `error` when the run failed. Unknown shapes yield an
 * error per case instead of a silent pass.
 */
export function parseClaudeReport(report: unknown): { cases: Map<string, ClaudeRunResult>; costUsd?: number; partial: boolean; partialReason?: string } {
  const root = asRecord(report);
  if (root === undefined) throw new Error("claude plugin eval: report is not a JSON object");
  const cases = new Map<string, ClaudeRunResult>();
  for (const item of Array.isArray(root.cases) ? root.cases : []) {
    const entry = asRecord(item);
    if (entry === undefined || typeof entry.name !== "string") continue;
    const runs = asRecord(entry.arms)?.with;
    const result: ClaudeRunResult = { trials: 0, correct: 0 };
    const errors: string[] = [];
    for (const runItem of Array.isArray(runs) ? runs : []) {
      const run = asRecord(runItem);
      if (run === undefined) continue;
      if (run.error !== undefined && run.error !== null && run.error !== false) {
        errors.push(typeof run.error === "string" ? run.error : JSON.stringify(run.error));
        continue;
      }
      const passed = graderPassed(run);
      if (passed === undefined) {
        errors.push(`no ${GRADER_NAME} grader result in run`);
        continue;
      }
      result.trials += 1;
      if (passed) result.correct += 1;
    }
    if (errors.length > 0) result.error = errors.join("; ");
    else if (result.trials === 0) result.error = "no runs in the with-plugin arm";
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
