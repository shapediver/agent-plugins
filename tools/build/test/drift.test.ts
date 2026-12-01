import assert from "node:assert/strict";
import { appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkDrift } from "../src/checks/drift.ts";
import { fixtureSource, makeBuiltRepo, writeJson } from "./fixtures.ts";

test("passes right after a build", async () => {
  assert.deepEqual((await checkDrift({ root: await makeBuiltRepo() })).errors, []);
});

test("fails when a generated file was edited by hand", async () => {
  const root = await makeBuiltRepo();
  appendFileSync(join(root, ".claude-plugin/marketplace.json"), " ");
  const out = await checkDrift({ root });
  assert.deepEqual(out.errors.length, 1);
  assert.match(out.errors[0] ?? "", /\.claude-plugin\/marketplace\.json: differs/);
});

test("fails when a generated file is missing", async () => {
  const root = await makeBuiltRepo();
  rmSync(join(root, "plugins/shapediver/.grok-plugin/plugin.json"));
  assert.match((await checkDrift({ root })).errors.join("\n"), /\.grok-plugin\/plugin\.json: missing/);
});

test("fails when the source changed without a rebuild", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/plugin.json", fixtureSource("2.0.0"));
  assert.ok((await checkDrift({ root })).errors.length >= 3);
});

test("reports generator errors", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "tools/build/overrides/grok.json", { version: "9.9.9" });
  assert.match((await checkDrift({ root })).errors.join("\n"), /generator failed: .*must not set "version"/);
});
