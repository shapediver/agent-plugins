import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { finishedReadPaths, parseAntigravityEvents } from "../src/antigravity-events.ts";

const known = ["shapediver-router", "shapediver-viewer", "shapediver-appbuilder-iframe"];
const fixture = readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "fixtures", "agy-1.5.17-routing-viewer.jsonl"), "utf8");

test("a real agy 1.5.17 run: skills read with read_file, in order, and the result's usage", () => {
  const run = parseAntigravityEvents(fixture, known);
  assert.deepEqual(run.used, ["shapediver-viewer", "shapediver-router"]);
  assert.equal(run.completed, true);
  assert.equal(run.error, undefined);
  assert.equal(run.usage.inputTokens, 27253);
  assert.equal(run.usage.outputTokens, 931 + 782);
});

test("only finished read steps of known skills count", () => {
  const step = (state: string, tool: string, path: string): string =>
    JSON.stringify({ event: "step_update", step_update: { state, step_type: "tool", tool_name: tool, tool_info: { name: tool, parameters: { Path: path } } } });
  const stream = [
    step("ACTIVE", "read_file", "/p/skills/shapediver-router/SKILL.md"),
    step("DONE", "list_dir", "/p/skills/shapediver-viewer/SKILL.md"),
    step("DONE", "read_file", "/p/skills/not-ours/SKILL.md"),
    step("DONE", "view_file", "/p/skills/shapediver-appbuilder-iframe/SKILL.md"),
    "plain log line",
    JSON.stringify({ event: "result", result: { status: "SUCCESS" } }),
  ].join("\n");
  assert.deepEqual(parseAntigravityEvents(stream, known).used, ["shapediver-appbuilder-iframe"]);
  assert.equal(finishedReadPaths({ step_type: "agent_response", state: "DONE" }), undefined);
});

test("a run without SUCCESS is an error", () => {
  assert.equal(parseAntigravityEvents("", known).error, "no result event");
  const failed = parseAntigravityEvents(JSON.stringify({ event: "result", result: { status: "ERROR", error: "authentication failed" } }), known);
  assert.equal(failed.completed, false);
  assert.equal(failed.error, "authentication failed");
});
