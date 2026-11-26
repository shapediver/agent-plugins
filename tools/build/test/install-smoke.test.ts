import assert from "node:assert/strict";
import { test } from "node:test";
import { claudeDetailsProblems, codexListProblems, componentCount } from "../src/install-smoke.ts";

// Copied from `claude plugin details shapediver@shapediver` (Claude Code 2.1.285).
const CLAUDE_DETAILS = `ShapeDiver (shapediver) 0.0.0
  Description: Work with ShapeDiver from your AI assistant: build App Builder apps in Grasshopper, and manage, compute and publish ShapeDiver models.
  Source: shapediver@shapediver

Component inventory
  Skills (11)  shapediver-appbuilder, shapediver-appbuilder-fork, shapediver-appbuilder-grasshopper, shapediver-appbuilder-iframe, shapediver-appbuilder-theme, shapediver-geometry-backend, shapediver-platform-backend, shapediver-platform-geometry-workflows, shapediver-router, shapediver-setup, shapediver-viewer
  Agents (0)
  Hooks (0)
  MCP servers (0)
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
  assert.equal(componentCount(CLAUDE_DETAILS, "Hooks"), 0);
  assert.equal(componentCount(CLAUDE_DETAILS, "Agents"), 0);
  assert.equal(componentCount(CLAUDE_DETAILS, "Commands"), undefined);
});

test("componentCount does not match a longer label", () => {
  assert.equal(componentCount("MCP servers (2)", "Servers"), undefined);
});

test("claude details pass when skills match and there are no hooks", () => {
  assert.deepEqual(claudeDetailsProblems(CLAUDE_DETAILS, 11), []);
});

test("claude details fail on a skill count mismatch", () => {
  assert.deepEqual(claudeDetailsProblems(CLAUDE_DETAILS, 12), ["Skills (11), expected 12"]);
});

test("claude details fail when hooks are present", () => {
  const withHooks = CLAUDE_DETAILS.replace("Hooks (0)", "Hooks (2)");
  assert.deepEqual(claudeDetailsProblems(withHooks, 11), ["Hooks (2), expected 0"]);
});

test("claude details fail when the inventory lines are missing", () => {
  assert.deepEqual(claudeDetailsProblems("ShapeDiver (shapediver) 0.0.0\n", 11), [
    "no Skills (N) line in details",
    "no Hooks (N) line in details",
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
