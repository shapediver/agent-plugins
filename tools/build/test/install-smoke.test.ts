import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  claudeDetailsProblems,
  claudeMcpListProblems,
  codexInstalledRoot,
  codexInstallProblems,
  codexListProblems,
  codexMcpListProblems,
  componentCount,
  runInstallSmoke,
} from "../src/install-smoke.ts";

// Copied from `claude plugin details shapediver@shapediver` (Claude Code 2.1.285), M1 package; token table cut.
const CLAUDE_DETAILS = `ShapeDiver (shapediver) 0.0.0
  Description: Work with ShapeDiver from your AI assistant: build App Builder apps in Grasshopper, and manage, compute and publish ShapeDiver models.
  Source: shapediver@shapediver

Component inventory
  Skills (11)  shapediver-appbuilder, shapediver-appbuilder-fork, shapediver-appbuilder-grasshopper, shapediver-appbuilder-iframe, shapediver-appbuilder-theme, shapediver-geometry-backend, shapediver-platform-backend, shapediver-platform-geometry-workflows, shapediver-router, shapediver-setup, shapediver-viewer
  Agents (0)
  Hooks (1)  SessionStart  (harness-only — no model context cost)
  MCP servers (1)  shapediver-local  (tool schemas resolved at runtime; not counted)
  LSP servers (0)
`;

// Copied from `codex plugin list` (codex-cli 0.169.0). The repository path is shortened.
const CODEX_LIST = `Marketplace \`shapediver\`
<repo>/.agents/plugins/marketplace.json

PLUGIN                 STATUS         VERSION  SOURCE
shapediver@shapediver  not installed           <repo>/plugins/shapediver
`;

test("componentCount reads a count from a component line", () => {
  assert.equal(componentCount(CLAUDE_DETAILS, "Skills"), 11);
  assert.equal(componentCount(CLAUDE_DETAILS, "Hooks"), 1);
  assert.equal(componentCount(CLAUDE_DETAILS, "MCP servers"), 1);
  assert.equal(componentCount(CLAUDE_DETAILS, "Agents"), 0);
  assert.equal(componentCount(CLAUDE_DETAILS, "Commands"), undefined);
});

test("componentCount does not match a longer label", () => {
  assert.equal(componentCount("MCP servers (2)", "Servers"), undefined);
});

test("claude details pass with the skills, the SessionStart hook and shapediver-local", () => {
  assert.deepEqual(claudeDetailsProblems(CLAUDE_DETAILS, 11), []);
});

test("claude details fail on a skill count mismatch", () => {
  assert.deepEqual(claudeDetailsProblems(CLAUDE_DETAILS, 12), ["Skills (11), expected 12"]);
});

test("claude details fail when extra hooks are present (for example a hooks/hooks.json)", () => {
  const withHooks = CLAUDE_DETAILS.replace("Hooks (1)  SessionStart", "Hooks (2)  SessionStart, PreToolUse");
  assert.deepEqual(claudeDetailsProblems(withHooks, 11), ["Hooks (2), expected 1"]);
});

test("claude details fail when the hook is not the SessionStart hook", () => {
  const other = CLAUDE_DETAILS.replace("Hooks (1)  SessionStart", "Hooks (1)  PreToolUse");
  assert.deepEqual(claudeDetailsProblems(other, 11), ["Hooks line does not name SessionStart"]);
});

test("claude details fail when the MCP server is missing", () => {
  const without = CLAUDE_DETAILS.replace(/MCP servers \(1\).*/, "MCP servers (0)");
  assert.deepEqual(claudeDetailsProblems(without, 11), ["MCP servers (0), expected 1"]);
});

test("claude details fail when the inventory lines are missing", () => {
  assert.deepEqual(claudeDetailsProblems("ShapeDiver (shapediver) 0.0.0\n", 11), [
    "no Skills (N) line in details",
    "no Hooks (N) line in details",
    "no MCP servers (N) line in details",
  ]);
});

test("codex list passes when exactly one line names the plugin", () => {
  assert.deepEqual(codexListProblems(CODEX_LIST), []);
});

test("codex list fails when the plugin is absent", () => {
  assert.deepEqual(codexListProblems("Marketplace `shapediver`\n\nPLUGIN   STATUS\n"), [
    "0 lines name shapediver@shapediver, expected 1",
  ]);
});

test("codex list fails when the plugin is listed twice", () => {
  const twice = `${CODEX_LIST}shapediver@shapediver  not installed  <repo>/plugins/shapediver\n`;
  assert.deepEqual(codexListProblems(twice), ["2 lines name shapediver@shapediver, expected 1"]);
});

test("codex list after install must show the plugin installed, enabled, at the source version", () => {
  const line = "shapediver@shapediver  installed, enabled  0.0.0    /repo/plugins/shapediver";
  assert.deepEqual(codexListProblems(line, { version: "0.0.0" }), []);
  assert.match(codexListProblems("shapediver@shapediver  available  0.0.0  /repo", { version: "0.0.0" }).join(), /not "installed, enabled"/);
  assert.match(codexListProblems(line, { version: "1.0.0" }).join(), /does not show version 1\.0\.0/);
});

test("the installed Codex plugin must hold every skill and the onboarding skill", () => {
  const root = mkdtempSync(join(tmpdir(), "codex-installed-"));
  for (const skill of ["shapediver-router", "shapediver-setup"]) {
    mkdirSync(join(root, "skills", skill), { recursive: true });
    writeFileSync(join(root, "skills", skill, "SKILL.md"), "---\nname: x\n---\n");
  }
  assert.deepEqual(codexInstallProblems(root, 2, "./skills/shapediver-setup/SKILL.md"), []);
  assert.match(codexInstallProblems(root, 3, "./skills/shapediver-setup/SKILL.md").join(), /2 installed skills, expected 3/);
  assert.match(codexInstallProblems(root, 2, "./skills/missing/SKILL.md").join(), /onboarding skill/);
  assert.equal(codexInstalledRoot("Added plugin.\nInstalled plugin root: /tmp/x/plugins/cache/shapediver/0.0.0\n"), "/tmp/x/plugins/cache/shapediver/0.0.0");
});

// Real output of `claude mcp list` (Claude Code 2.1.332) after the key mapping; the path is shortened.
const CLAUDE_MCP_LIST = `Checking MCP server health…

plugin:shapediver:shapediver-local: node /repo/plugins/shapediver/server/index.mjs - ✔ Connected
`;

test("claude mcp list passes with exactly one connected shapediver-local server", () => {
  assert.deepEqual(claudeMcpListProblems(CLAUDE_MCP_LIST), []);
});

test("claude mcp list fails with zero servers", () => {
  assert.deepEqual(claudeMcpListProblems("Checking MCP server health…\n\nNo MCP servers configured.\n"), [
    "0 MCP server lines in claude mcp list, expected exactly 1 (plugin:shapediver:shapediver-local)",
  ]);
});

test("claude mcp list fails with two servers", () => {
  const twice = `${CLAUDE_MCP_LIST}plugin:shapediver:shapediver-local: node /other/server/index.mjs - ✔ Connected\n`;
  assert.match(claudeMcpListProblems(twice).join(), /2 MCP server lines/);
});

test("claude mcp list fails when a second server has another name", () => {
  const second = `${CLAUDE_MCP_LIST}plugin:other:other-server: node /x/index.mjs - ✔ Connected\n`;
  assert.match(claudeMcpListProblems(second).join(), /2 MCP server lines/);
  assert.match(claudeMcpListProblems(CLAUDE_MCP_LIST.replace("plugin:shapediver:shapediver-local", "plugin:other:other-server")).join(), /shows plugin:other:other-server, expected/);
});

test("claude mcp list fails when the server is not connected", () => {
  const failed = CLAUDE_MCP_LIST.replace("✔ Connected", "✗ Failed to connect");
  assert.match(claudeMcpListProblems(failed).join(), /is not connected/);
});

// Real output of `codex mcp list` (codex-cli 0.169.0); the plugin path is shortened.
const CODEX_MCP_LIST = `Name  Command  Args  Env  Cwd  Status  Auth
shapediver-local  node  /repo/plugins/shapediver/server/index.mjs  PLUGIN_DATA=*****, PLUGIN_ROOT=*****  /repo/plugins/shapediver  enabled  Unsupported
`;

test("codex mcp list passes with exactly one shapediver-local row and no SHAPEDIVER_ variable", () => {
  assert.deepEqual(codexMcpListProblems(CODEX_MCP_LIST), []);
});

test("codex mcp list fails with zero servers", () => {
  assert.match(codexMcpListProblems("No MCP servers configured yet.\n").join(), /no server table/);
});

test("codex mcp list fails with two servers or a second server with another name", () => {
  assert.match(codexMcpListProblems(`${CODEX_MCP_LIST}shapediver-local  node  /repo/x/server/index.mjs  -  /repo  enabled  Unsupported\n`).join(), /2 MCP servers/);
  assert.match(codexMcpListProblems(`${CODEX_MCP_LIST}other-server  node  /x/index.mjs  -  /x  enabled  Unsupported\n`).join(), /2 MCP servers/);
  assert.match(codexMcpListProblems(CODEX_MCP_LIST.replace("shapediver-local  node", "other-server  node")).join(), /shows other-server, expected shapediver-local/);
});

test("codex mcp list fails when Env shows a SHAPEDIVER_ variable", () => {
  const leaked = CODEX_MCP_LIST.replace("PLUGIN_DATA=*****", "SHAPEDIVER_ACCESS_KEY_ID=*****");
  assert.match(codexMcpListProblems(leaked).join(), /Env shows a SHAPEDIVER_ variable/);
});

test("codex mcp list fails when the args do not end with the bundled server", () => {
  const wrong = CODEX_MCP_LIST.replace("/repo/plugins/shapediver/server/index.mjs", "/repo/plugins/shapediver/other.mjs");
  assert.match(codexMcpListProblems(wrong).join(), /do not end with \/server\/index\.mjs/);
});

test("a required client that is not installed fails instead of being skipped", () => {
  assert.throws(() => runInstallSmoke("/nowhere", ["vibe"]), /unknown client/);
});
