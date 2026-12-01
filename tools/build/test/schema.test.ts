import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkSchemas } from "../src/checks/schema.ts";
import { REPO_ROOT, SCHEMAS_DIR } from "../src/paths.ts";
import { SCHEMAS, metaFileName } from "../src/schemas.ts";
import { fixtureSource, makeBuiltRepo, writeJson } from "./fixtures.ts";

const vendored = join(REPO_ROOT, SCHEMAS_DIR);

function copySchemas(): string {
  const dir = mkdtempSync(join(tmpdir(), "sd-schemas-"));
  cpSync(vendored, dir, { recursive: true });
  return dir;
}

test("passes on a valid fixture", async () => {
  const root = await makeBuiltRepo();
  const out = await checkSchemas({ root }, { schemasDir: vendored });
  assert.deepEqual(out.errors, []);
});

test("passes on the repository", async () => {
  assert.deepEqual((await checkSchemas({ root: REPO_ROOT })).errors, []);
});

test("fails on an unknown top-level key in the source manifest", async () => {
  const root = await makeBuiltRepo({ ...fixtureSource(), unknownKey: true });
  const out = await checkSchemas({ root }, { schemasDir: vendored });
  assert.ok(out.errors.some((error) => error.includes('"unknownKey"') && error.includes("plugins/shapediver/plugin.json")));
});

test("fails on a wrong $schema in the source manifest", async () => {
  const root = await makeBuiltRepo({ ...fixtureSource(), $schema: "https://example.com/other.json" });
  const out = await checkSchemas({ root }, { schemasDir: vendored });
  assert.ok(out.errors.some((error) => error.includes("/$schema")));
});

test("fails on an invalid Antigravity manifest", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/.antigravity-plugin/plugin.json", { name: "shapediver", suggestedPrompts: ["a", "b", "c", "d"] });
  const out = await checkSchemas({ root }, { schemasDir: vendored });
  assert.ok(out.errors.some((error) => error.includes(".antigravity-plugin/plugin.json /suggestedPrompts")));
});

test("fails when a vendored schema was edited", async () => {
  const root = await makeBuiltRepo();
  const dir = copySchemas();
  const file = join(dir, SCHEMAS[0]?.file ?? "");
  writeFileSync(file, `${readFileSync(file, "utf8")} `);
  const out = await checkSchemas({ root }, { schemasDir: dir });
  assert.ok(out.errors.some((error) => error.includes("does not match")));
});

test("reports a schema URL that did not resolve", async () => {
  const root = await makeBuiltRepo();
  const dir = copySchemas();
  const schema = SCHEMAS[0];
  assert.ok(schema !== undefined);
  writeJson(dir, metaFileName(schema), { url: schema.url, status: "unresolved", checked: "2026-01-01", error: "HTTP 404" });
  const out = await checkSchemas({ root }, { schemasDir: dir });
  assert.ok(out.errors.some((error) => error.includes("did not resolve") && error.includes("HTTP 404")));
});
