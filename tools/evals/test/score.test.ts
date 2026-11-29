import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { queryCases, readJsonFile, type RoutingCase, routingCases } from "../src/cases.ts";
import { type CaseOutcome, outcomeFor, score, today, toMarkdown, writeSummary } from "../src/score.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/routing-cases.json", import.meta.url));

function at(cases: RoutingCase[], index: number): RoutingCase {
  const routingCase = cases[index];
  assert.ok(routingCase !== undefined);
  return routingCase;
}

function viewerQueries(correct: number, total: number): CaseOutcome[] {
  const cases = queryCases(
    "shapediver-viewer",
    Array.from({ length: total }, (_, index) => ({ query: `q${index}`, should_trigger: true })),
  );
  return cases.map((routingCase, index) => outcomeFor(routingCase, { requested: 1, trials: 1, correct: index < correct ? 1 : 0 }));
}

test("accuracy per skill passes at 90% and fails below", () => {
  const passing = score(viewerQueries(9, 10), { client: "claude", date: "2026-11-26" });
  assert.deepEqual(passing.groups, [{ group: "shapediver-viewer", correct: 9, total: 10, accuracy: 0.9, pass: true }]);
  assert.equal(passing.pass, true);
  const failing = score(viewerQueries(8, 10), { client: "claude", date: "2026-11-26" });
  assert.equal(failing.groups[0]?.pass, false);
  assert.equal(failing.pass, false);
});

test("trials count per run, not per case", () => {
  const routingCase = at(queryCases("shapediver-viewer", [{ query: "q", should_trigger: true }]), 0);
  const summary = score([outcomeFor(routingCase, { requested: 3, trials: 3, correct: 2 })], { client: "codex", date: "d" });
  assert.equal(summary.groups[0]?.total, 3);
  assert.equal(summary.groups[0]?.correct, 2);
});

test("one wrong act/build routing case fails the run even when accuracy passes", () => {
  const routing = routingCases(readJsonFile(FIXTURE));
  const outcomes = [
    ...viewerQueries(10, 10),
    outcomeFor(at(routing, 0), { requested: 10, trials: 10, correct: 10 }),
    outcomeFor(at(routing, 1), { requested: 10, trials: 10, correct: 9 }), // build, 90%: group passes, but misrouted
    outcomeFor(at(routing, 2), { requested: 10, trials: 10, correct: 10 }),
    outcomeFor(at(routing, 3), { requested: 10, trials: 10, correct: 9 }), // kind none: not a pair case
  ];
  const summary = score(outcomes, { client: "claude", date: "d" });
  assert.ok(summary.groups.every((group) => group.pass));
  assert.deepEqual(summary.misrouted, [at(routing, 1).id]);
  assert.equal(summary.pass, false);
});

test("errored and partial runs never pass", () => {
  const routingCase = at(queryCases("shapediver-viewer", [{ query: "q", should_trigger: true }]), 0);
  const errored = score([outcomeFor(routingCase, { requested: 1, trials: 0, correct: 0, error: "401" })], { client: "codex", date: "d" });
  assert.deepEqual(errored.errored, [routingCase.id]);
  assert.equal(errored.pass, false);
  const partial = score(viewerQueries(10, 10), { client: "claude", date: "d", partial: true, partialReason: "cost_ceiling" });
  assert.equal(partial.pass, false);
  assert.equal(score([], { client: "claude", date: "d" }).pass, false);
});

test("a failed or missing run is never hidden by the finished ones", () => {
  const routingCase = at(queryCases("shapediver-viewer", [{ query: "q", should_trigger: true }]), 0);
  // One success plus one timeout: 1 of 2 requested, errored, FAIL.
  const timeout = score([outcomeFor(routingCase, { requested: 2, trials: 1, correct: 1, error: "timeout" })], { client: "claude", date: "d" });
  assert.equal(timeout.groups[0]?.total, 2);
  assert.equal(timeout.groups[0]?.accuracy, 0.5);
  assert.deepEqual(timeout.errored, [routingCase.id]);
  assert.equal(timeout.pass, false);
  // A truncated report: fewer runs than requested and no error message.
  const truncated = score([outcomeFor(routingCase, { requested: 3, trials: 2, correct: 2 })], { client: "claude", date: "d" });
  assert.deepEqual(truncated.errored, [routingCase.id]);
  assert.equal(truncated.pass, false);
  assert.match(toMarkdown(truncated), /1 run\(s\) errored or missing/);
  // An error on an otherwise complete case still fails.
  const noted = score([outcomeFor(routingCase, { requested: 1, trials: 1, correct: 1, error: "grader crashed" })], { client: "claude", date: "d" });
  assert.equal(noted.pass, false);
  assert.throws(() => outcomeFor(routingCase, { requested: 1, trials: 2, correct: 2 }), /impossible/);
});

test("Markdown summary lists groups and wrong cases", () => {
  const routing = routingCases(readJsonFile(FIXTURE));
  const outcomes = [
    outcomeFor(at(routing, 0), { requested: 1, trials: 1, correct: 1 }),
    outcomeFor(at(routing, 2), { requested: 1, trials: 1, correct: 0, used: ["shapediver-router", "shapediver-appbuilder"] }),
  ];
  const markdown = toMarkdown(score(outcomes, { client: "codex", date: "2026-11-26", costUsd: 0.1234, costEstimated: true }));
  assert.match(markdown, /## Routing evals: codex, 2026-11-26/);
  assert.match(markdown, /\*\*FAIL\*\*/);
  assert.match(markdown, /Cost: \$0\.12 \(estimate/);
  assert.match(markdown, /\| shapediver-appbuilder \| 1 \| 1 \| 100\.0% \| pass \|/);
  assert.match(markdown, /\| shapediver-appbuilder-grasshopper \| 0 \| 1 \| 0\.0% \| FAIL \|/);
  assert.match(markdown, /misrouted act\/build/);
  assert.match(markdown, /shapediver-router, shapediver-appbuilder/);
});

test("writeSummary writes evals/results/<client>-<date>.json", () => {
  const root = mkdtempSync(join(tmpdir(), "evals-test-"));
  const summary = score(viewerQueries(1, 1), { client: "claude", date: "2026-11-26" });
  const file = writeSummary(root, summary);
  assert.equal(file, join(root, "evals", "results", "claude-2026-11-26.json"));
  assert.ok(existsSync(file));
  assert.equal(JSON.parse(readFileSync(file, "utf8")).client, "claude");
});

test("today formats the local date", () => {
  assert.equal(today(new Date(2026, 0, 5)), "2026-01-05");
});
