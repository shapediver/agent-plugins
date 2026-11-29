import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { estimateCostUsd, parseCodexEvents, skillsIn, skillsReadBy, stopReason } from "../src/codex-events.ts";

const KNOWN = ["shapediver-router", "shapediver-appbuilder", "shapediver-appbuilder-fork"];
const SKILLS = "/tmp/home/plugins/cache/shapediver/shapediver/0.0.0/skills";

function line(value: unknown): string {
  return JSON.stringify(value);
}

test("skillsIn finds known skills by their SKILL.md path only", () => {
  assert.deepEqual(skillsIn(`sed -n '1,200p' ${SKILLS}/shapediver-appbuilder-fork/SKILL.md`, KNOWN), ["shapediver-appbuilder-fork"]);
  assert.deepEqual(skillsIn(`cat ${SKILLS}/shapediver-router/SKILL.md ${SKILLS}/shapediver-appbuilder/SKILL.md`, KNOWN), [
    "shapediver-router",
    "shapediver-appbuilder",
  ]);
  assert.deepEqual(skillsIn(`ls ${SKILLS}/shapediver-appbuilder/`, KNOWN), []);
  assert.deepEqual(skillsIn(`cat ~/.agents/skills/pdf/SKILL.md`, KNOWN), []);
});

test("parseCodexEvents reads commands, usage and ignores log lines and output", () => {
  const stdout = [
    line({ type: "thread.started", thread_id: "t" }),
    line({ type: "turn.started" }),
    "2026-11-26T22:43:14Z ERROR codex_api: something logged",
    line({ type: "item.started", item: { id: "1", type: "command_execution", command: `bash -lc "sed -n '1,120p' ${SKILLS}/shapediver-router/SKILL.md"`, status: "in_progress" } }),
    line({
      type: "item.completed",
      item: { id: "1", type: "command_execution", command: `bash -lc "sed -n '1,120p' ${SKILLS}/shapediver-router/SKILL.md"`, exit_code: 0, status: "completed" },
    }),
    line({
      type: "item.completed",
      item: {
        id: "2",
        type: "command_execution",
        command: `bash -lc "cat ${SKILLS}/shapediver-appbuilder/SKILL.md"`,
        aggregated_output: `see ${SKILLS}/shapediver-appbuilder-fork/SKILL.md`,
        exit_code: 0,
        status: "completed",
      },
    }),
    line({ type: "item.completed", item: { id: "3", type: "agent_message", text: `I used ${SKILLS}/shapediver-appbuilder-fork/SKILL.md` } }),
    line({ type: "turn.completed", usage: { input_tokens: 20000, cached_input_tokens: 10000, output_tokens: 1000 } }),
  ].join("\n");
  const run = parseCodexEvents(stdout, KNOWN);
  assert.deepEqual(run.used, ["shapediver-router", "shapediver-appbuilder"]);
  assert.equal(run.completed, true);
  assert.equal(run.error, undefined);
  assert.deepEqual(run.usage, { inputTokens: 20000, cachedInputTokens: 10000, outputTokens: 1000 });
});

test("only a successful, completed read of SKILL.md counts as a skill load", () => {
  const completed = (id: string, command: string | string[], exitCode: number, type = "command_execution") =>
    line({ type: "item.completed", item: { id, type, command, exit_code: exitCode, status: exitCode === 0 ? "completed" : "failed" } });
  const stdout = [
    line({ type: "item.started", item: { id: "0", type: "command_execution", command: `cat ${SKILLS}/shapediver-appbuilder-fork/SKILL.md` } }),
    completed("1", `ls ${SKILLS}/shapediver-appbuilder-fork/SKILL.md`, 0),
    completed("2", `cat ${SKILLS}/shapediver-appbuilder-fork/SKILL.md`, 1),
    completed("3", `echo x > ${SKILLS}/shapediver-appbuilder-fork/SKILL.md`, 0),
    line({ type: "item.completed", item: { id: "4", type: "file_change", changes: [{ path: `${SKILLS}/shapediver-appbuilder-fork/SKILL.md`, kind: "update" }] } }),
    completed("5", `grep -l x ${SKILLS}/shapediver-appbuilder-fork/SKILL.md`, 0),
    completed("6", ["powershell", "-Command", "Get-Content C:\\Users\\me\\.codex\\plugins\\cache\\shapediver\\skills\\shapediver-appbuilder\\SKILL.md"], 0),
    line({ type: "turn.completed", usage: {} }),
  ].join("\n");
  assert.deepEqual(parseCodexEvents(stdout, KNOWN).used, ["shapediver-appbuilder"]);
  assert.deepEqual(skillsReadBy(`head -n 50 ${SKILLS}/shapediver-router/SKILL.md | tail -n 10`, KNOWN), ["shapediver-router"]);
  assert.deepEqual(skillsReadBy(`ls -la ${SKILLS}/shapediver-router/SKILL.md`, KNOWN), []);
  assert.deepEqual(skillsReadBy(`concatenate ${SKILLS}/shapediver-router/SKILL.md`, KNOWN), []);
});

test("parseCodexEvents reports the last error when the turn never completes", () => {
  const stdout = [
    line({ type: "thread.started", thread_id: "t" }),
    line({ type: "error", message: "Reconnecting... 5/5 (unexpected status 401 Unauthorized)" }),
    line({ type: "turn.failed", error: { message: "unexpected status 401 Unauthorized" } }),
  ].join("\n");
  const run = parseCodexEvents(stdout, KNOWN);
  assert.equal(run.completed, false);
  assert.equal(run.error, "unexpected status 401 Unauthorized");
  assert.equal(parseCodexEvents("", KNOWN).error, "no turn.completed event");
});

test("estimateCostUsd prices uncached, cached and output tokens", () => {
  const cost = estimateCostUsd({ inputTokens: 1_000_000, cachedInputTokens: 400_000, outputTokens: 100_000 }, { input: 2, cachedInput: 1, output: 10 });
  assert.equal(cost, 0.6 * 2 + 0.4 * 1 + 0.1 * 10);
});

test("a recorded Codex 0.169 run (OpenRouter, routing-001) reads the router, then setup and its Codex reference", () => {
  const stdout = readFileSync(new URL("./fixtures/codex-0.169-openrouter-routing-001.jsonl", import.meta.url), "utf8");
  const run = parseCodexEvents(stdout, ["shapediver-router", "shapediver-setup", "shapediver-viewer"]);
  assert.deepEqual(run.used, ["shapediver-router", "shapediver-setup"]);
  assert.equal(run.completed, true);
  assert.equal(run.error, undefined);
  assert.deepEqual(run.usage, { inputTokens: 74248, cachedInputTokens: 52213, outputTokens: 443 });
});

test("stopReason ends the run on login and provider limits, not on other errors", () => {
  assert.equal(stopReason("Reconnecting... 5/5 (unexpected status 401 Unauthorized)"), "auth_failed");
  assert.equal(
    stopReason("unexpected status 402 Payment Required: This request requires more credits, or fewer max_tokens."),
    "provider_limit",
  );
  assert.equal(stopReason("unexpected status 429 Too Many Requests: rate limit exceeded"), "provider_limit");
  assert.equal(stopReason("codex exec exited with 1"), undefined);
});
