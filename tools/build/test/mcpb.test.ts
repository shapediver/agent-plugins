import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MCPB_INSTALL_COMMAND, assembleBundle, bundleFileName, bundleFiles, bundleProblems } from "../src/mcpb.ts";
import { fixtureSource, makeBuiltRepo, writeFile } from "./fixtures.ts";

async function completeRepo(): Promise<string> {
  const root = await makeBuiltRepo(fixtureSource("4.5.6"));
  writeFile(root, "plugins/shapediver/server/index.mjs", "// server\n");
  writeFile(root, "plugins/shapediver/server/THIRD_PARTY_NOTICES.txt", "notices\n");
  writeFile(root, "plugins/shapediver/assets/icon.png", "png\n");
  return root;
}

test("bundle holds the manifest, the server entry point, its licence notices and the icon", () => {
  assert.deepEqual(
    bundleFiles().map((file) => file.to),
    ["manifest.json", "server/index.mjs", "server/THIRD_PARTY_NOTICES.txt", "icon.png"],
  );
});

test("reports a missing server, notices and icon without failing on them elsewhere", async () => {
  const problems = bundleProblems(await makeBuiltRepo());
  assert.equal(problems.length, 3);
  assert.match(problems[0] ?? "", /server\/index\.mjs is missing/);
  assert.match(problems[1] ?? "", /THIRD_PARTY_NOTICES\.txt is missing/);
  assert.match(problems[2] ?? "", /icon\.png is missing; MCP Bundles need a PNG icon/);
});

test("reports a stale manifest", async () => {
  const root = await completeRepo();
  appendFileSync(join(root, "packaging/mcpb/manifest.json"), " ");
  assert.match(bundleProblems(root).join("\n"), /differs from a fresh generator run/);
});

test("assembles the bundle folder and names the file after the version", async () => {
  const root = await completeRepo();
  assert.deepEqual(bundleProblems(root), []);
  const out = mkdtempSync(join(tmpdir(), "sd-mcpb-"));
  assert.deepEqual(assembleBundle(root, out), ["manifest.json", "server/index.mjs", "server/THIRD_PARTY_NOTICES.txt", "icon.png"]);
  assert.equal(readFileSync(join(out, "manifest.json"), "utf8"), readFileSync(join(root, "packaging/mcpb/manifest.json"), "utf8"));
  assert.equal(readFileSync(join(out, "server/index.mjs"), "utf8"), "// server\n");
  assert.equal(bundleFileName(root), "shapediver-4.5.6.mcpb");
});

test("the install command pins an exact CLI version and runs no install scripts", () => {
  assert.match(MCPB_INSTALL_COMMAND, /^npm install --global --ignore-scripts @anthropic-ai\/mcpb@\d+\.\d+\.\d+$/);
});
