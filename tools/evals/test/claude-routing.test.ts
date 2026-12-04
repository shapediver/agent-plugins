import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isCorrect, queryCases, usedSkillTools } from "../src/cases.ts";
import { decideRun } from "../src/claude.ts";
import { ANSWER, GRADER_NAME, NO_OTHER_SKILL } from "../src/claude-cases.ts";
import { bundledServer, listServerTools, toolSkills } from "../src/tool-mocks.ts";

const KNOWN = ["shapediver-router", "shapediver-models", "shapediver-model-insights", "shapediver-platform-backend", "shapediver-setup"];
const TOOL_SKILL = new Map([
  ["list_models", "shapediver-models"],
  ["list_saved_states", "shapediver-models"],
  ["get_credit_usage", "shapediver-model-insights"],
]);
const NO_BUNDLE = existsSync(bundledServer()) ? false : "run npm run build:server first";

/** A trace.jsonl with the given assistant tool calls, in order. */
function trace(calls: { name: string; input?: Record<string, unknown> }[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sd-claude-routing-"));
  const file = join(dir, "trace.jsonl");
  const lines = calls.map((call, index) =>
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: `t${index}`, name: call.name, input: call.input ?? {} }] } }),
  );
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

const tool = (name: string) => ({ name: `mcp__plugin_shapediver_shapediver-local__${name}` });
const skill = (name: string) => ({ name: "Skill", input: { skill: `shapediver:${name}` } });

test("toolSkills reads the skill each tool names; whoami names none to open", () => {
  const skills = toolSkills([
    { name: "list_models", description: "Searches models. Open the shapediver-models skill before the first call: it has the rules." },
    { name: "get_credit_usage", description: "Credits. Open the shapediver-model-insights skill before the first call." },
    { name: "whoami", description: "Shows the account. The shapediver-setup skill explains the result." },
  ]);
  assert.deepEqual([...skills], [
    ["list_models", "shapediver-models"],
    ["get_credit_usage", "shapediver-model-insights"],
  ]);
});

test("the bundled server names an act skill for every tool except whoami", { skip: NO_BUNDLE }, async () => {
  const { tools } = await listServerTools();
  const skills = toolSkills(tools);
  for (const { name } of tools) {
    if (name === "whoami") assert.equal(skills.has(name), false);
    else assert.ok(["shapediver-models", "shapediver-model-insights"].includes(skills.get(name) ?? ""), `${name} names no act skill`);
  }
});

test("D25: an account request passes by its skill's tools, not by another skill's tools or a skill off the route", () => {
  const models = { type: "skill", skill: "shapediver-models" } as const;
  const account = (calls: string[]) => ({ calls, toolSkill: TOOL_SKILL });
  assert.equal(isCorrect(models, [], KNOWN, account(["list_saved_states"])), true);
  assert.equal(isCorrect(models, ["shapediver-router"], KNOWN, account(["list_models"])), true);
  assert.equal(isCorrect(models, [], KNOWN, account(["get_credit_usage"])), false);
  assert.equal(isCorrect(models, [], KNOWN, account(["whoami"])), false);
  assert.equal(isCorrect(models, ["shapediver-setup"], KNOWN, account(["list_models"])), false);
  assert.equal(isCorrect(models, ["shapediver-platform-backend"], KNOWN, account(["list_models"])), false);
  assert.equal(isCorrect(models, [], KNOWN), false, "runners without tool calls keep the skill rule");
  // Build skills have no tools, so a tool call never stands in for them.
  assert.equal(usedSkillTools("shapediver-platform-backend", [], KNOWN, account(["list_models"])), false);
  // A router hand-off that accepts the act skill passes by its tools too.
  const [handoff] = queryCases("shapediver-router", [{ query: "credits?", should_trigger: true, also_accept: ["shapediver-model-insights"] }]);
  assert.ok(handoff !== undefined);
  assert.equal(isCorrect(handoff.expect, [], KNOWN, account(["get_credit_usage"])), true);
  assert.equal(isCorrect(handoff.expect, [], KNOWN, account(["list_models"])), false);
});

test("decideRun reads the route from the trace and needs every judge to pass", () => {
  const [models] = queryCases("shapediver-models", [{ query: "which saved states?", should_trigger: true }]);
  assert.ok(models !== undefined);
  const graders = (answer: boolean) =>
    new Map([
      [GRADER_NAME, false],
      [NO_OTHER_SKILL, true],
      [ANSWER, answer],
    ]);
  const toolsOnly = trace([{ name: "ToolSearch", input: { query: "select:list_saved_states" } }, tool("list_saved_states")]);
  assert.deepEqual(decideRun(models, { graders: graders(true), tracePath: toolsOnly }, KNOWN, TOOL_SKILL), { correct: true, used: ["tool:list_saved_states"] });
  assert.equal(decideRun(models, { graders: graders(false), tracePath: toolsOnly }, KNOWN, TOOL_SKILL)?.correct, false);
  const setup = trace([tool("list_saved_states"), skill("shapediver-setup")]);
  assert.deepEqual(decideRun(models, { graders: graders(true), tracePath: setup }, KNOWN, TOOL_SKILL), {
    correct: false,
    used: ["shapediver-setup", "tool:list_saved_states"],
  });
  const opened = trace([skill("shapediver-models"), tool("list_saved_states")]);
  assert.equal(decideRun(models, { graders: graders(true), tracePath: opened }, KNOWN, TOOL_SKILL)?.correct, true);
  // No trace: the Skill graders decide.
  assert.equal(decideRun(models, { graders: graders(true), tracePath: "/no/such/trace.jsonl" }, KNOWN, TOOL_SKILL), undefined);
  assert.equal(decideRun(models, { graders: graders(true) }, KNOWN, TOOL_SKILL), undefined);
});
