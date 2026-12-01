import assert from "node:assert/strict";
import { test } from "node:test";
import { antigravityStopReason, installedPlugins, main as antigravity } from "../src/antigravity.ts";
import { parseRunOptions } from "../src/cli-common.ts";

test("run options have the documented defaults", () => {
  assert.deepEqual(parseRunOptions([]), { maxCostUsd: 5, json: false, runs: 1, source: "all", keepTemp: false, baseline: false, help: false });
});

test("run options parse values and reject bad ones", () => {
  const options = parseRunOptions(["--case", "embed", "--limit", "3", "--max-cost-usd", "1", "--json", "--runs", "2", "--source", "routing"]);
  assert.equal(options.casePattern, "embed");
  assert.equal(options.limit, 3);
  assert.equal(options.maxCostUsd, 1);
  assert.equal(options.json, true);
  assert.equal(options.runs, 2);
  assert.equal(options.source, "routing");
  assert.throws(() => parseRunOptions(["--max-cost-usd", "0"]), /positive number/);
  assert.throws(() => parseRunOptions(["--limit", "1.5"]), /positive integer/);
  assert.throws(() => parseRunOptions(["--source", "x"]), /--source/);
  assert.throws(() => parseRunOptions(["--unknown"]));
  assert.equal(parseRunOptions(["--concurrency", "4"]).concurrency, 4);
  assert.throws(() => parseRunOptions(["--concurrency", "9"]), /1-8/);
});

test("the Antigravity runner prints help and reads agy's plugin list", async () => {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    assert.equal(await antigravity(["--help"]), 0);
  } finally {
    console.log = original;
  }
  assert.match(lines.join("\n"), /eval:antigravity/);
  assert.deepEqual(installedPlugins('[{"name":"shapediver","enabled":true},{"name":"other"}]'), ["shapediver", "other"]);
  assert.deepEqual(installedPlugins("[]"), []);
  assert.deepEqual(installedPlugins("not json"), []);
  assert.equal(antigravityStopReason("RESOURCE_EXHAUSTED: You have exhausted your quota"), "provider_limit");
  assert.equal(antigravityStopReason("no result event: Error: authentication timed out."), "auth_failed");
  assert.equal(antigravityStopReason("HTTP 429 Too Many Requests"), "provider_limit");
  assert.equal(antigravityStopReason("agy exited with a signal (timeout?)"), undefined);
});
