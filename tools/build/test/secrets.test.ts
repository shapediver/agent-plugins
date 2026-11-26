import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSecrets } from "../src/checks/secrets.ts";
import { makeBuiltRepo, writeFile } from "./fixtures.ts";

// Assembled at runtime so this file itself never contains a token-shaped string.
const fakeGithubToken = ["ghp", "_", "wWPw5k4aXcaT4fNP0Ucn", "ZwJUVFk6LO0pINUx"].join("");

test("passes on a clean fixture", async () => {
  const out = await checkSecrets({ root: await makeBuiltRepo() });
  assert.deepEqual(out.errors, []);
  assert.match(out.notes.join(), /scanned \d+ files/);
});

test("fails on a token in a repository file", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "docs/notes.md", `token: ${fakeGithubToken}\n`);
  const out = await checkSecrets({ root });
  assert.equal(out.errors.length, 1);
  assert.match(out.errors[0] ?? "", /docs\/notes\.md/);
  assert.doesNotMatch(out.errors[0] ?? "", new RegExp(fakeGithubToken), "secrets are masked in the report");
});

test("skips node_modules", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "node_modules/pkg/index.js", `const t = "${fakeGithubToken}";\n`);
  assert.deepEqual((await checkSecrets({ root })).errors, []);
});
