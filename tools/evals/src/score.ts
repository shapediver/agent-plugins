// Scoring and reporting shared by every client runner (M0 plan, WP9 thresholds):
//   - trigger accuracy per skill and client: correct trials / trials, pass at >= 0.9;
//   - no misrouted act/build case from evals/routing/cases.json.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describeExpectation, type Expectation, type RoutingCase } from "./cases.ts";

export const ACCURACY_THRESHOLD = 0.9;
/** Routing case kinds that form the act/build pairs; any miss among them fails the run. */
export const PAIR_KINDS: ReadonlySet<string> = new Set(["act", "build"]);

export interface CaseOutcome {
  id: string;
  query: string;
  group: string;
  source: RoutingCase["source"];
  kind?: string;
  expect: Expectation;
  /** Runs of this case that finished (errored runs are not counted). */
  trials: number;
  /** Finished runs that met the expectation. */
  correct: number;
  /** Skills seen in the runs, when the client tells us (Codex); empty when unknown. */
  used: string[];
  error?: string;
}

export interface GroupScore {
  group: string;
  correct: number;
  total: number;
  accuracy: number;
  pass: boolean;
}

export interface Summary {
  client: string;
  date: string;
  pass: boolean;
  /** True when the run stopped early (cost cap, auth failure, interruption). */
  partial: boolean;
  partialReason?: string;
  costUsd?: number;
  /** Whether costUsd is an estimate at assumed prices (Codex) rather than the client's own figure. */
  costEstimated?: boolean;
  threshold: number;
  groups: GroupScore[];
  /** Act/build routing cases with at least one wrong or missing trial. */
  misrouted: string[];
  /** Cases that produced no finished trial. */
  errored: string[];
  cases: CaseOutcome[];
}

export function outcomeFor(routingCase: RoutingCase, fields: Pick<CaseOutcome, "trials" | "correct"> & Partial<CaseOutcome>): CaseOutcome {
  const outcome: CaseOutcome = {
    id: routingCase.id,
    query: routingCase.query,
    group: routingCase.group,
    source: routingCase.source,
    expect: routingCase.expect,
    used: [],
    ...fields,
  };
  if (routingCase.kind !== undefined) outcome.kind = routingCase.kind;
  return outcome;
}

export interface ScoreOptions {
  client: string;
  date: string;
  partial?: boolean;
  partialReason?: string;
  costUsd?: number;
  costEstimated?: boolean;
}

export function score(outcomes: readonly CaseOutcome[], options: ScoreOptions): Summary {
  const byGroup = new Map<string, { correct: number; total: number }>();
  for (const outcome of outcomes) {
    const entry = byGroup.get(outcome.group) ?? { correct: 0, total: 0 };
    entry.correct += outcome.correct;
    entry.total += outcome.trials;
    byGroup.set(outcome.group, entry);
  }
  const groups = [...byGroup.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, { correct, total }]): GroupScore => {
      const accuracy = total === 0 ? 0 : correct / total;
      return { group, correct, total, accuracy, pass: total > 0 && accuracy >= ACCURACY_THRESHOLD };
    });
  const misrouted = outcomes
    .filter((outcome) => outcome.source === "routing" && outcome.kind !== undefined && PAIR_KINDS.has(outcome.kind))
    .filter((outcome) => outcome.trials === 0 || outcome.correct < outcome.trials)
    .map((outcome) => outcome.id);
  const errored = outcomes.filter((outcome) => outcome.trials === 0).map((outcome) => outcome.id);
  const partial = options.partial ?? false;
  const summary: Summary = {
    client: options.client,
    date: options.date,
    pass: !partial && outcomes.length > 0 && errored.length === 0 && misrouted.length === 0 && groups.every((group) => group.pass),
    partial,
    threshold: ACCURACY_THRESHOLD,
    groups,
    misrouted,
    errored,
    cases: [...outcomes],
  };
  if (options.partialReason !== undefined) summary.partialReason = options.partialReason;
  if (options.costUsd !== undefined) summary.costUsd = options.costUsd;
  if (options.costEstimated !== undefined) summary.costEstimated = options.costEstimated;
  return summary;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export function toMarkdown(summary: Summary): string {
  const lines: string[] = [];
  lines.push(`## Routing evals: ${summary.client}, ${summary.date}`);
  lines.push("");
  const verdict = summary.pass ? "PASS" : "FAIL";
  const partial = summary.partial ? ` (partial: ${summary.partialReason ?? "stopped early"})` : "";
  lines.push(`**${verdict}**${partial}. Threshold: ${percent(summary.threshold)} trigger accuracy per skill; no misrouted act/build case.`);
  if (summary.costUsd !== undefined) {
    lines.push("");
    lines.push(`Cost: $${summary.costUsd.toFixed(2)}${summary.costEstimated === true ? " (estimate at assumed list prices)" : ""}`);
  }
  lines.push("");
  lines.push("| Skill | Correct | Trials | Accuracy | Result |");
  lines.push("| --- | ---: | ---: | ---: | --- |");
  for (const group of summary.groups) {
    lines.push(`| ${cell(group.group)} | ${group.correct} | ${group.total} | ${percent(group.accuracy)} | ${group.pass ? "pass" : "FAIL"} |`);
  }
  const wrong = summary.cases.filter((outcome) => outcome.trials === 0 || outcome.correct < outcome.trials);
  if (wrong.length > 0) {
    lines.push("");
    lines.push("Wrong or failed cases:");
    lines.push("");
    lines.push("| Case | Expected | Correct/Trials | Skills used | Note |");
    lines.push("| --- | --- | ---: | --- | --- |");
    for (const outcome of wrong) {
      const flag = summary.misrouted.includes(outcome.id) ? "misrouted act/build; " : "";
      lines.push(
        `| ${cell(outcome.id)} | ${cell(describeExpectation(outcome.expect))} | ${outcome.correct}/${outcome.trials} | ${cell(outcome.used.join(", ") || "-")} | ${cell(flag + (outcome.error ?? ""))} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Local date as YYYY-MM-DD. */
export function today(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Writes evals/results/<client>-<date>.json below `root`; returns the path. */
export function writeSummary(root: string, summary: Summary): string {
  const dir = join(root, "evals", "results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${summary.client}-${summary.date}.json`);
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
  return file;
}
