import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkPackageRules, checkPath, configuredPaths } from "../src/checks/package-rules.ts";
import { fixtureOverrides, fixtureSource, makeBuiltRepo, writeFile, writeJson } from "./fixtures.ts";

const plugin = (root: string): string => join(root, "plugins/shapediver");

test("passes on a built fixture", async () => {
  assert.deepEqual((await checkPackageRules({ root: await makeBuiltRepo() })).errors, []);
});

for (const path of ["hooks/hooks.json", "agents/reviewer.md", "commands/run.md", "rules/style.md", "bin/tool"]) {
  test(`fails when ${path} exists at the plugin root`, async () => {
    const root = await makeBuiltRepo();
    writeFile(plugin(root), path, "x\n");
    const out = await checkPackageRules({ root });
    assert.ok(out.errors.some((error) => /must not exist/.test(error)), out.errors.join("\n"));
  });
}

test("fails on anything at the plugin root this milestone does not ship", async () => {
  const root = await makeBuiltRepo();
  writeFile(plugin(root), "scratch/notes.md", "notes\n");
  writeJson(plugin(root), "extra.json", {});
  writeFile(plugin(root), ".env.example", "X=1\n");
  const errors = (await checkPackageRules({ root })).errors.join("\n");
  for (const entry of ["scratch", "extra.json", ".env.example"]) {
    assert.match(errors, new RegExp(`plugins/shapediver/${entry.replace(".", "\\.")}: not part of the package`));
  }
});

test("fails on a version that is not semantic", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/plugin.json", { ...fixtureSource(), version: "not-semver" });
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /is not a semantic version/);
});

test("fails on the Grok client-config folder, which M1 removed", async () => {
  const root = await makeBuiltRepo();
  writeFile(plugin(root), "client-config/grok/mcp.json", "{}\n");
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /plugins\/shapediver\/client-config: not part of the package/);
});

test("a nested bin/ folder is allowed", async () => {
  const root = await makeBuiltRepo();
  writeFile(plugin(root), "skills/x/bin/tool.md", "x\n");
  assert.deepEqual((await checkPackageRules({ root })).errors, []);
});

test("fails on a path without ./", async () => {
  const overrides = { ...fixtureOverrides(), antigravity: { logo: "assets/logo.svg" } };
  const out = await checkPackageRules({ root: await makeBuiltRepo(fixtureSource(), overrides) });
  assert.match(out.errors.join("\n"), /\.antigravity-plugin\/plugin\.json \/logo: "assets\/logo\.svg" must start with \.\//);
});

test("fails on a path that leaves the plugin", async () => {
  const source = fixtureSource();
  const openai = (source.extensions as Record<string, Record<string, unknown>>)["com.openai"];
  assert.ok(openai !== undefined);
  openai.onboardingSkill = "./../../README.md";
  const out = await checkPackageRules({ root: await makeBuiltRepo(source) });
  assert.match(out.errors.join("\n"), /onboardingSkill: ".*" resolves outside plugins\/shapediver\//);
});

test("fails on a symlink that resolves outside the plugin", async () => {
  const root = await makeBuiltRepo();
  const outside = mkdtempSync(join(tmpdir(), "sd-outside-"));
  mkdirSync(join(plugin(root), "skills"), { recursive: true });
  symlinkSync(outside, join(plugin(root), "skills/escape"));
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /symlink resolves outside the plugin/);
});

test("a symlink inside the plugin is allowed", async () => {
  const root = await makeBuiltRepo();
  symlinkSync(join(plugin(root), "assets/logo.svg"), join(plugin(root), "assets/alias.svg"));
  assert.deepEqual((await checkPackageRules({ root })).errors, []);
});

test("fails when a generated manifest has another version", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/.grok-plugin/plugin.json", { name: "shapediver", version: "0.0.1" });
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /\.grok-plugin\/plugin\.json: version "0\.0\.1" differs/);
});

test("fails when a marketplace entry has another version", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, ".claude-plugin/marketplace.json", {
    name: "shapediver",
    plugins: [{ name: "shapediver", source: "./plugins/shapediver", version: "0.0.1" }],
  });
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /marketplace\.json \/plugins\/0: version "0\.0\.1" differs/);
});

test("fails when the Claude marketplace entry has no version", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, ".claude-plugin/marketplace.json", { name: "shapediver", plugins: [{ name: "shapediver", source: "./plugins/shapediver" }] });
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /"version" missing/);
});

test("configuredPaths finds path keys and path-like strings, not URLs", () => {
  const found = configuredPaths({
    logo: "./assets/logo.svg",
    homepage: "https://example.com",
    args: ["${PLUGIN_ROOT}/server/index.mjs", "--flag"],
    skills: ["skills"],
  });
  assert.deepEqual(found, [
    { pointer: "/logo", path: "./assets/logo.svg" },
    { pointer: "/args/0", path: "${PLUGIN_ROOT}/server/index.mjs" },
    { pointer: "/skills/0", path: "skills" },
  ]);
});

test("configuredPaths treats a user_config reference as a setting, not a path", () => {
  assert.deepEqual(configuredPaths({ env: { A: "${user_config.access_key_id}", B: "${HOME}/x" } }), [{ pointer: "/env/B", path: "${HOME}/x" }]);
});

test("fails when the .mcpb manifest has another version", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "packaging/mcpb/manifest.json", { name: "shapediver", version: "0.0.1" });
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /packaging\/mcpb\/manifest\.json: version "0\.0\.1" differs/);
});

test("fails when the hook file runs a script outside the plugin", async () => {
  const root = await makeBuiltRepo();
  writeJson(root, "plugins/shapediver/client-hooks/claude/hooks.json", {
    hooks: { SessionStart: [{ hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/../x.mjs"] }] }] },
  });
  assert.match((await checkPackageRules({ root })).errors.join("\n"), /client-hooks\/claude\/hooks\.json .*resolves outside/);
});

test("checkPath accepts plugin-root variables and rejects escapes", () => {
  const root = "/repo/plugins/shapediver";
  assert.equal(checkPath("${CLAUDE_PLUGIN_ROOT}/server/index.mjs", root, root), undefined);
  assert.equal(checkPath("${PLUGIN_ROOT}", root, root), undefined);
  assert.match(checkPath("${GROK_PLUGIN_ROOT}/server/index.mjs", root, root) ?? "", /must start with \.\/ or \$\{PLUGIN_ROOT\} or \$\{CLAUDE_PLUGIN_ROOT\}/);
  assert.equal(checkPath("./plugins/shapediver", "/repo", root), undefined);
  assert.match(checkPath("${PLUGIN_ROOT}/../x", root, root) ?? "", /outside/);
  assert.match(checkPath("/abs/path", root, root) ?? "", /must start with/);
});
