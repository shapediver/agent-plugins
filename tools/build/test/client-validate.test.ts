import assert from "node:assert/strict";
import { test } from "node:test";
import { antigravityWarnings, clientRuns } from "../src/client-validate.ts";

test("Antigravity's JSON report fails on unapproved warnings and on unreadable output", () => {
  assert.deepEqual(antigravityWarnings(JSON.stringify({ valid: true, warnings: [] })), []);
  assert.deepEqual(antigravityWarnings(JSON.stringify({ warnings: ["manifest found for several tools"] })), ["warning: manifest found for several tools"]);
  assert.deepEqual(
    antigravityWarnings(JSON.stringify({ diagnostics: [{ severity: "error", message: "e" }, { severity: "warning", message: "multi-tool repository" }] })),
    ["error: e", "warning: multi-tool repository"],
  );
  assert.match(antigravityWarnings("not json").join(), /could not read/);
});

test("agy 1.5.17's findings: the precedence warning is approved, anything else fails", () => {
  const report = (findings: unknown[]): string => JSON.stringify({ manifest: ".antigravity-plugin/plugin.json", components: { skills: 11 }, findings });
  const precedence = { severity: "warning", file: "plugin.json", message: "ignored: .antigravity-plugin/plugin.json takes precedence" };
  assert.deepEqual(antigravityWarnings(report([precedence])), []);
  assert.deepEqual(antigravityWarnings(report([precedence, { severity: "warning", file: "skills/x/SKILL.md", message: "the body is 26098 bytes; only the first 24000 are loaded" }])), [
    "warning: skills/x/SKILL.md: the body is 26098 bytes; only the first 24000 are loaded",
  ]);
  assert.deepEqual(antigravityWarnings(report([{ ...precedence, file: "other.json" }])), ["warning: other.json: ignored: .antigravity-plugin/plugin.json takes precedence"]);
  assert.deepEqual(antigravityWarnings(report([{ severity: "error", file: "a", message: "broken" }])), ["error: a: broken"]);
});

test("only Antigravity's run inspects its report", () => {
  const runs = clientRuns("/repo");
  assert.equal(runs.find((run) => run.bin === "agy")?.inspect, antigravityWarnings);
  assert.ok(runs.filter((run) => run.bin !== "agy").every((run) => run.inspect === undefined));
});
