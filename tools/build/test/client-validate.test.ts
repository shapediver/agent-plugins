import assert from "node:assert/strict";
import { test } from "node:test";
import { antigravityWarnings, clientRuns } from "../src/client-validate.ts";

test("Antigravity's JSON report fails on unapproved warnings and on unreadable output", () => {
  const withServers = (report: Record<string, unknown>): string => JSON.stringify({ components: { mcpServers: 1 }, ...report });
  assert.deepEqual(antigravityWarnings(withServers({ valid: true, warnings: [] })), []);
  assert.deepEqual(antigravityWarnings(withServers({ warnings: ["manifest found for several tools"] })), ["warning: manifest found for several tools"]);
  assert.deepEqual(
    antigravityWarnings(withServers({ diagnostics: [{ severity: "error", message: "e" }, { severity: "warning", message: "multi-tool repository" }] })),
    ["error: e", "warning: multi-tool repository"],
  );
  assert.match(antigravityWarnings("not json").join(), /could not read/);
});

test("agy 1.5.17's findings: the precedence warning is approved, anything else fails", () => {
  const report = (findings: unknown[]): string =>
    JSON.stringify({ manifest: ".antigravity-plugin/plugin.json", components: { skills: 11, mcpServers: 1 }, findings });
  const precedence = { severity: "warning", file: "plugin.json", message: "ignored: .antigravity-plugin/plugin.json takes precedence" };
  assert.deepEqual(antigravityWarnings(report([precedence])), []);
  assert.deepEqual(antigravityWarnings(report([precedence, { severity: "warning", file: "skills/x/SKILL.md", message: "the body is 26098 bytes; only the first 24000 are loaded" }])), [
    "warning: skills/x/SKILL.md: the body is 26098 bytes; only the first 24000 are loaded",
  ]);
  assert.deepEqual(antigravityWarnings(report([{ ...precedence, file: "other.json" }])), ["warning: other.json: ignored: .antigravity-plugin/plugin.json takes precedence"]);
  assert.deepEqual(antigravityWarnings(report([{ severity: "error", file: "a", message: "broken" }])), ["error: a: broken"]);
});

test("the other clients' MCP files are approved findings: .mcp.json and mcp.json are never loaded by Antigravity", () => {
  const report = (findings: unknown[]): string => JSON.stringify({ components: { mcpServers: 1 }, findings });
  const claudeFile = {
    severity: "warning",
    file: ".mcp.json",
    message: "never loaded: this is Claude Code's file name. Move the servers to mcp_config.json",
  };
  const portableFile = { severity: "warning", file: "mcp.json", message: "never loaded: mcp.json is read only for Agent Plugins plugins (Codex, Vibe)" };
  assert.deepEqual(antigravityWarnings(report([claudeFile, portableFile])), []);
  assert.deepEqual(antigravityWarnings(report([{ ...claudeFile, message: "never loaded: something else" }])), [
    "warning: .mcp.json: never loaded: something else",
  ]);
  assert.deepEqual(antigravityWarnings(report([{ ...portableFile, file: "other.json" }])), [
    "warning: other.json: never loaded: mcp.json is read only for Agent Plugins plugins (Codex, Vibe)",
  ]);
});

test("Antigravity must load exactly one MCP server", () => {
  const report = (mcpServers: unknown): string => JSON.stringify({ components: { mcpServers }, findings: [] });
  assert.deepEqual(antigravityWarnings(report(1)), []);
  assert.deepEqual(antigravityWarnings(report(0)), ["error: agy loads 0 MCP servers, expected 1 (shapediver-local from mcp_config.json)"]);
  assert.deepEqual(antigravityWarnings(report(2)), ["error: agy loads 2 MCP servers, expected 1 (shapediver-local from mcp_config.json)"]);
  assert.deepEqual(antigravityWarnings(JSON.stringify({ findings: [] })), ["error: agy loads null MCP servers, expected 1 (shapediver-local from mcp_config.json)"]);
});

test("only Antigravity's run inspects its report", () => {
  const runs = clientRuns("/repo");
  assert.equal(runs.find((run) => run.bin === "agy")?.inspect, antigravityWarnings);
  assert.ok(runs.filter((run) => run.bin !== "agy").every((run) => run.inspect === undefined));
});
