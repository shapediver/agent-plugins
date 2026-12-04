import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { queryCases, readJsonFile, routingCases } from "../src/cases.ts";
import { ACT_ANSWER_CRITERIA, ANSWER, caseYaml, GRADER_NAME, gradersFor, NO_OTHER_SKILL, parseClaudeReport, skillInputPattern, writeClaudeCases } from "../src/claude-cases.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/routing-cases.json", import.meta.url));
const KNOWN = ["shapediver-appbuilder", "shapediver-appbuilder-fork", "shapediver-platform-backend", "shapediver-router", "shapediver-setup"];

test("skill input pattern matches plain and namespaced names, not longer names", () => {
  const regex = new RegExp(skillInputPattern(["shapediver-appbuilder"]));
  assert.ok(regex.test('{"skill": "shapediver-appbuilder"}'));
  assert.ok(regex.test('{"skill":"shapediver:shapediver-appbuilder","args":""}'));
  assert.ok(!regex.test('{"skill": "shapediver-appbuilder-fork"}'));
  assert.ok(!regex.test('{"skill": "anthropic-skills:shapediver-appbuilder"}'));
  const any = new RegExp(skillInputPattern(KNOWN));
  assert.ok(any.test('{"skill": "shapediver:shapediver-router"}'));
  assert.ok(!any.test('{"skill": "pdf"}'));
});

test("an expected-skill case becomes a case.yaml with route graders", () => {
  const routingCase = routingCases(readJsonFile(FIXTURE))[0];
  assert.ok(routingCase !== undefined);
  const yaml = parse(caseYaml(routingCase, { knownSkills: KNOWN, runs: 2 })) as Record<string, unknown>;
  assert.equal(yaml.schema_version, "1.1");
  assert.equal(yaml.name, routingCase.id);
  assert.equal(yaml.runs, 2);
  assert.deepEqual(yaml.tags, ["routing", "build"]);
  const execution = yaml.execution as Record<string, unknown>;
  assert.equal(execution.prompt, "Embed my ShapeDiver model in my website");
  assert.deepEqual(execution.allowed_tools, ["Skill", "Read", "Glob", "Grep"]);
  // The App Builder family entry also counts when one family skill opens directly.
  assert.deepEqual(yaml.graders, [
    { name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern(["shapediver-appbuilder", "shapediver-appbuilder-fork"]), min: 1 },
    {
      name: NO_OTHER_SKILL,
      type: "tool_used",
      tool: "Skill",
      input_match: skillInputPattern(["shapediver-platform-backend", "shapediver-setup"]),
      min: 0,
      max: 0,
    },
  ]);
});

test("route graders allow the family router and forbid every other skill", () => {
  const [fork] = queryCases("shapediver-appbuilder-fork", [{ query: "q", should_trigger: true }]);
  assert.ok(fork !== undefined);
  const forbidden = gradersFor(fork, KNOWN).find((grader) => grader.name === NO_OTHER_SKILL);
  const regex = new RegExp(String(forbidden?.input_match));
  assert.ok(!regex.test('{"skill":"shapediver-appbuilder"}'));
  assert.ok(!regex.test('{"skill":"shapediver-router"}'));
  assert.ok(regex.test('{"skill":"shapediver-platform-backend"}'));
  const [setup] = queryCases("shapediver-setup", [{ query: "q", should_trigger: true }]);
  assert.ok(setup !== undefined);
  assert.equal(gradersFor(setup, KNOWN).some((grader) => grader.type === "tool_order"), false);
});

test("also_accept lets the accepted skill pass and keeps forbidding the rest", () => {
  const known = [...KNOWN, "shapediver-models"];
  const [both] = queryCases("shapediver-platform-backend", [{ query: "q", should_trigger: true, also_accept: ["shapediver-models"] }]);
  assert.ok(both !== undefined);
  const graders = gradersFor(both, known);
  const used = new RegExp(String(graders.find((grader) => grader.name === GRADER_NAME)?.input_match));
  assert.ok(used.test('{"skill":"shapediver-platform-backend"}'));
  assert.ok(used.test('{"skill":"shapediver:shapediver-models"}'));
  assert.ok(!used.test('{"skill":"shapediver-setup"}'));
  const forbidden = new RegExp(String(graders.find((grader) => grader.name === NO_OTHER_SKILL)?.input_match));
  assert.ok(!forbidden.test('{"skill":"shapediver-models"}'));
  assert.ok(!forbidden.test('{"skill":"shapediver-router"}'));
  assert.ok(forbidden.test('{"skill":"shapediver-setup"}'));
  assert.ok(forbidden.test('{"skill":"shapediver-appbuilder-fork"}'));
});

test("router queries grade only the router's use; they may hand over", () => {
  const [router] = queryCases("shapediver-router", [{ query: "how do I embed a model?", should_trigger: true }]);
  assert.ok(router !== undefined);
  assert.deepEqual(router.expect, { type: "skill", skill: "shapediver-router", handoff: true });
  assert.deepEqual(gradersFor(router, KNOWN).map((grader) => grader.name), [GRADER_NAME]);
});

test("account act cases also grade the answer; build cases do not", () => {
  const [act, build] = routingCases([
    { query: "List my models", expected_skill: "shapediver-router", kind: "act" },
    { query: "Write code that lists my models", expected_skill: "shapediver-platform-backend", kind: "build" },
  ]);
  assert.ok(act !== undefined && build !== undefined);
  const actGraders = gradersFor(act, KNOWN);
  assert.deepEqual(actGraders.map((grader) => grader.name), [GRADER_NAME, NO_OTHER_SKILL, ANSWER]);
  assert.equal(actGraders.at(-1)?.type, "llm");
  assert.match(String(actGraders.at(-1)?.criteria), /does not ask the user to paste/);
  assert.deepEqual(gradersFor(build, KNOWN).map((grader) => grader.name), [GRADER_NAME, NO_OTHER_SKILL]);
});

test("no-skill and not-this-skill cases forbid the Skill call on both arms", () => {
  const none = routingCases(readJsonFile(FIXTURE))[3];
  assert.ok(none !== undefined);
  const noneYaml = parse(caseYaml(none, { knownSkills: KNOWN, runs: 1 })) as { graders: Record<string, unknown>[] };
  assert.deepEqual(noneYaml.graders[0], {
    name: GRADER_NAME,
    type: "tool_used",
    tool: "Skill",
    input_match: skillInputPattern(KNOWN),
    min: 0,
    max: 0,
    arm: "both",
  });
  const not = queryCases("shapediver-appbuilder", [{ query: "bake a cake", should_trigger: false }])[0];
  assert.ok(not !== undefined);
  const notYaml = parse(caseYaml(not, { knownSkills: KNOWN, runs: 1 })) as { graders: Record<string, unknown>[] };
  assert.equal(notYaml.graders[0]?.input_match, skillInputPattern(["shapediver-appbuilder"]));
  assert.equal(notYaml.graders[0]?.max, 0);
});

test("prompts with YAML-special characters survive the round trip", () => {
  const [routingCase] = routingCases([{ query: 'Is "App Builder: fork" # or iframe? - yes', expected_skill: null, kind: "none" }]);
  assert.ok(routingCase !== undefined);
  const yaml = parse(caseYaml(routingCase, { knownSkills: KNOWN, runs: 1 })) as { execution: { prompt: string } };
  assert.equal(yaml.execution.prompt, 'Is "App Builder: fork" # or iframe? - yes');
});

test("writeClaudeCases writes one case directory per case", () => {
  const dir = mkdtempSync(join(tmpdir(), "evals-test-"));
  const cases = routingCases(readJsonFile(FIXTURE));
  writeClaudeCases(dir, cases, { knownSkills: KNOWN, runs: 1 });
  for (const routingCase of cases) {
    const file = join(dir, routingCase.id, "case.yaml");
    assert.ok(existsSync(file));
    assert.match(readFileSync(file, "utf8"), /schema_version: "1\.1"/);
  }
});

test("parseClaudeReport counts with-arm runs by the skill-used grader", () => {
  const report = {
    schemaVersion: 1,
    partial: false,
    costUsd: 0.42,
    cases: [
      {
        name: "a",
        arms: {
          with: [
            { graders: [{ name: GRADER_NAME, passed: true, scored: true }] },
            { graders: [{ name: GRADER_NAME, passed: false, scored: true }] },
          ],
          without: [{ graders: [{ name: GRADER_NAME, passed: false }] }],
        },
      },
      { name: "b", arms: { with: [{ error: "timeout" }] } },
      { name: "c", arms: { with: [{ graders: { [GRADER_NAME]: { passed: true } } }] } },
      { name: "d", arms: { with: [{ something: 1 }] } },
    ],
  };
  const parsed = parseClaudeReport(report);
  assert.equal(parsed.costUsd, 0.42);
  assert.equal(parsed.partial, false);
  assert.deepEqual(parsed.cases.get("a"), { trials: 2, correct: 1 });
  assert.deepEqual(parsed.cases.get("b"), { trials: 0, correct: 0, error: "timeout" });
  assert.deepEqual(parsed.cases.get("c"), { trials: 1, correct: 1 });
  assert.equal(parsed.cases.get("d")?.trials, 0);
  assert.match(parsed.cases.get("d")?.error ?? "", /no skill-used grader/);
  assert.equal(parseClaudeReport({ partial: true, partialReason: "cost_ceiling", cases: [] }).partialReason, "cost_ceiling");
  assert.throws(() => parseClaudeReport([]), /not a JSON object/);
});

test("parseClaudeReport needs every grader of a case to pass, and keeps errors next to successes", () => {
  const names = new Map([["e", [GRADER_NAME, NO_OTHER_SKILL, ANSWER]]]);
  const run = (noOther: boolean, answer?: boolean) => ({
    graders: [
      { name: GRADER_NAME, passed: true },
      { name: NO_OTHER_SKILL, passed: noOther },
      ...(answer === undefined ? [] : [{ name: ANSWER, passed: answer }]),
    ],
  });
  const report = { cases: [{ name: "e", arms: { with: [run(true, true), run(false, true), run(true), { error: "timed out after 300s" }] } }] };
  const parsed = parseClaudeReport(report, names).cases.get("e");
  // Run 2 loaded a forbidden skill: finished but wrong. Run 3 lacks the answer grade: errored. Run 4 timed out.
  assert.equal(parsed?.trials, 2);
  assert.equal(parsed?.correct, 1);
  assert.match(parsed?.error ?? "", /no answer grader result/);
  assert.match(parsed?.error ?? "", /timed out/);
  const aborted = parseClaudeReport({ cases: [{ name: "a", arms: { with: [{ aborted: { tool: "x" }, graders: [{ name: GRADER_NAME, passed: true }] }] } }] });
  assert.equal(aborted.cases.get("a")?.trials, 0);
});

test("cases of an act skill with tools get the answer judge; with also_accept, router hand-offs too (D25)", () => {
  const known = [...KNOWN, "shapediver-models", "shapediver-model-insights"];
  const act = ["shapediver-models", "shapediver-model-insights"];
  const [models] = queryCases("shapediver-models", [{ query: "list my models", should_trigger: true }]);
  const [handoff] = queryCases("shapediver-router", [{ query: "credits last month?", should_trigger: true, also_accept: ["shapediver-model-insights"] }]);
  const [plainRouter] = queryCases("shapediver-router", [{ query: "how do I embed?", should_trigger: true }]);
  const [build] = queryCases("shapediver-platform-backend", [{ query: "write SDK code", should_trigger: true }]);
  assert.ok(models !== undefined && handoff !== undefined && plainRouter !== undefined && build !== undefined);
  const modelsGraders = gradersFor(models, known, act);
  assert.deepEqual(modelsGraders.map((grader) => grader.name), [GRADER_NAME, NO_OTHER_SKILL, ANSWER]);
  assert.equal(modelsGraders.at(-1)?.criteria, ACT_ANSWER_CRITERIA);
  assert.match(ACT_ANSWER_CRITERIA, /not connected/);
  assert.match(ACT_ANSWER_CRITERIA, /does not ask the user to paste/);
  assert.deepEqual(gradersFor(handoff, known, act).map((grader) => grader.name), [GRADER_NAME, ANSWER]);
  assert.deepEqual(gradersFor(plainRouter, known, act).map((grader) => grader.name), [GRADER_NAME]);
  assert.deepEqual(gradersFor(build, known, act).map((grader) => grader.name), [GRADER_NAME, NO_OTHER_SKILL]);
  // Without act skills (the default) nothing changes.
  assert.deepEqual(gradersFor(models, known).map((grader) => grader.name), [GRADER_NAME, NO_OTHER_SKILL]);
  const yaml = parse(caseYaml(models, { knownSkills: known, actSkills: act, runs: 1 })) as { graders: { name: string }[] };
  assert.deepEqual(yaml.graders.map((grader) => grader.name), [GRADER_NAME, NO_OTHER_SKILL, ANSWER]);
});

test("parseClaudeReport lets the runner decide a run and collects what it saw", () => {
  const report = {
    cases: [
      {
        name: "a",
        arms: {
          with: [
            { tracePath: "/t/1", graders: [{ name: GRADER_NAME, passed: false }, { name: ANSWER, passed: true }] },
            { tracePath: "/t/2", graders: [{ name: GRADER_NAME, passed: true }, { name: ANSWER, passed: true }] },
            { graders: [{ name: GRADER_NAME, passed: true }, { name: ANSWER, passed: true }] },
          ],
        },
      },
    ],
  };
  const seen: { name: string; tracePath?: string; graders: [string, boolean][] }[] = [];
  const parsed = parseClaudeReport(report, new Map([["a", [GRADER_NAME, ANSWER]]]), "with", (name, run) => {
    const entry: { name: string; tracePath?: string; graders: [string, boolean][] } = { name, graders: [...run.graders] };
    if (run.tracePath !== undefined) entry.tracePath = run.tracePath;
    seen.push(entry);
    if (run.tracePath === undefined) return undefined;
    return run.tracePath === "/t/1" ? { correct: true, used: ["tool:list_models"] } : { correct: false, used: ["shapediver-models"] };
  });
  assert.deepEqual(seen.map((entry) => entry.tracePath), ["/t/1", "/t/2", undefined]);
  assert.deepEqual(seen[0]?.graders, [
    [GRADER_NAME, false],
    [ANSWER, true],
  ]);
  // Run 1 the runner passes, run 2 it fails, run 3 (no trace) the graders pass.
  assert.deepEqual(parsed.cases.get("a"), { trials: 3, correct: 2, used: ["tool:list_models", "shapediver-models"] });
});
