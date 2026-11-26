import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { queryCases, readJsonFile, routingCases } from "../src/cases.ts";
import { caseYaml, GRADER_NAME, parseClaudeReport, skillInputPattern, writeClaudeCases } from "../src/claude-cases.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/routing-cases.json", import.meta.url));
const KNOWN = ["shapediver-appbuilder", "shapediver-appbuilder-fork", "shapediver-router"];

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

test("an expected-skill case becomes a case.yaml with a tool_used Skill grader", () => {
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
  assert.deepEqual(yaml.graders, [
    { name: GRADER_NAME, type: "tool_used", tool: "Skill", input_match: skillInputPattern(["shapediver-appbuilder"]), min: 1 },
  ]);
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
