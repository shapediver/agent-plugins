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
  writeFile(root, "plugins/shapediver/LICENSE", "MIT\n");
  return root;
}

test("bundle holds the manifest, the server entry point, its licence notices and the icon", () => {
  assert.deepEqual(
    bundleFiles().map((file) => file.to),
    ["manifest.json", "server/index.mjs", "server/THIRD_PARTY_NOTICES.txt", "LICENSE", "icon.png"],
  );
});

test("reports a missing server, notices, licence and icon without failing on them elsewhere", async () => {
  const problems = bundleProblems(await makeBuiltRepo()).join("\n");
  assert.match(problems, /server\/index\.mjs is missing/);
  assert.match(problems, /THIRD_PARTY_NOTICES\.txt is missing/);
  assert.match(problems, /LICENSE is missing/);
  assert.match(problems, /icon\.png is missing; MCP Bundles need a PNG icon/);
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
  assert.deepEqual(assembleBundle(root, out), ["manifest.json", "server/index.mjs", "server/THIRD_PARTY_NOTICES.txt", "LICENSE", "icon.png"]);
  assert.equal(readFileSync(join(out, "manifest.json"), "utf8"), readFileSync(join(root, "packaging/mcpb/manifest.json"), "utf8"));
  assert.equal(readFileSync(join(out, "server/index.mjs"), "utf8"), "// server\n");
  assert.equal(bundleFileName(root), "shapediver-4.5.6.mcpb");
});

test("the CLI is installed from its own lockfile with scripts off, at the tested version", async () => {
  const { readFileSync: read } = await import("node:fs");
  assert.equal(MCPB_INSTALL_COMMAND, "npm ci --prefix packaging/mcpb-cli --ignore-scripts");
  const pkg = JSON.parse(read(new URL("../../../packaging/mcpb-cli/package.json", import.meta.url), "utf8"));
  const { MCPB_CLI_VERSION } = await import("../src/mcpb.ts");
  assert.equal(pkg.dependencies["@anthropic-ai/mcpb"], MCPB_CLI_VERSION);
  const lock = JSON.parse(read(new URL("../../../packaging/mcpb-cli/package-lock.json", import.meta.url), "utf8"));
  assert.equal(lock.packages["node_modules/@anthropic-ai/mcpb"].version, MCPB_CLI_VERSION);
  assert.match(read(new URL("../../../packaging/mcpb-cli/.npmrc", import.meta.url), "utf8"), /ignore-scripts=true/);
});
