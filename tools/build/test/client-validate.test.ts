import assert from "node:assert/strict";
import { test } from "node:test";
import { antigravityWarnings, clientRuns } from "../src/client-validate.ts";

test("Antigravity's JSON report fails on any warning and on unreadable output", () => {
  assert.deepEqual(antigravityWarnings(JSON.stringify({ valid: true, warnings: [] })), []);
  assert.deepEqual(antigravityWarnings(JSON.stringify({ warnings: ["manifest found for several tools"] })), ["warning: manifest found for several tools"]);
  assert.deepEqual(
    antigravityWarnings(JSON.stringify({ diagnostics: [{ severity: "error", message: "e" }, { severity: "warning", message: "multi-tool repository" }] })),
    ["warning: multi-tool repository"],
  );
  assert.match(antigravityWarnings("not json").join(), /could not read/);
});

test("only Antigravity's run inspects its report", () => {
  const runs = clientRuns("/repo");
  assert.equal(runs.find((run) => run.bin === "agy")?.inspect, antigravityWarnings);
  assert.ok(runs.filter((run) => run.bin !== "agy").every((run) => run.inspect === undefined));
});
