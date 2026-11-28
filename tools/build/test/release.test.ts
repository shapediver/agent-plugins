import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRelease, listedPlaceholders } from "../src/checks/release.ts";
import { fixtureSource, makeBuiltRepo, writeFile } from "./fixtures.ts";

const header = "# comment\n\n";

/** The parts the Claude Desktop bundle needs (server, notices, PNG icon). */
function addBundleParts(root: string): void {
  writeFile(root, "plugins/shapediver/server/index.mjs", "// server\n");
  writeFile(root, "plugins/shapediver/server/THIRD_PARTY_NOTICES.txt", "notices\n");
  writeFile(root, "plugins/shapediver/assets/icon.png", "png\n");
  writeFile(root, "plugins/shapediver/LICENSE", "MIT\n");
}

test("passes with no placeholders, a licence and the bundle parts", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "tools/build/placeholder-assets.txt", header);
  addBundleParts(root);
  assert.deepEqual((await checkRelease({ root })).errors, []);
});

test("fails without the built server, its notices or the PNG icon", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "tools/build/placeholder-assets.txt", header);
  const errors = (await checkRelease({ root })).errors.join("\n");
  assert.match(errors, /\.mcpb: .*server\/index\.mjs is missing/);
  assert.match(errors, /\.mcpb: .*THIRD_PARTY_NOTICES\.txt is missing/);
  assert.match(errors, /\.mcpb: .*icon\.png is missing/);
});

test("fails while PLACEHOLDERS lists files", async () => {
  const root = await makeBuiltRepo();
  writeFile(root, "tools/build/placeholder-assets.txt", `${header}logo.svg\nicon.svg\n`);
  addBundleParts(root);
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
