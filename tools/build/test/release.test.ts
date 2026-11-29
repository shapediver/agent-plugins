import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRelease, listedPlaceholders } from "../src/checks/release.ts";
import { fixtureSource, makeBuiltRepo, writeFile } from "./fixtures.ts";

const header = "# comment\n\n";

test("passes with no placeholders and a licence", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "plugins/shapediver/assets/PLACEHOLDERS", header);
  assert.deepEqual((await checkRelease({ root })).errors, []);
});

test("fails while PLACEHOLDERS lists files", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "plugins/shapediver/assets/PLACEHOLDERS", `${header}logo.svg\nicon.svg\n`);
  const out = await checkRelease({ root });
  assert.equal(out.errors.length, 2);
  assert.match(out.errors[0] ?? "", /assets\/logo\.svg: placeholder asset/);
});

test("fails when the licence is missing", async () => {
  const source = fixtureSource();
  delete source.license;
  const out = await checkRelease({ root: await makeBuiltRepo(source) });
  assert.match(out.errors.join("\n"), /"license" missing/);
});

test("listedPlaceholders ignores comments and blank lines", () => {
  assert.deepEqual(listedPlaceholders("# a\n\n logo.svg \r\n#b\nicon.svg"), ["logo.svg", "icon.svg"]);
});
