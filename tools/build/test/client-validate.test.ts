import assert from "node:assert/strict";
import { test } from "node:test";
import { ANTIGRAVITY_APPROVED, antigravityWarnings, clientEnv, clientRuns, grokInspectProblems, grokInstallCheck } from "../src/client-validate.ts";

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

test("an approved finding at severity error still fails: approvals cover warnings only", () => {
  const cases = [
    { file: "plugin.json", message: "ignored: .antigravity-plugin/plugin.json takes precedence" },
    { file: ".mcp.json", message: "never loaded: this is Claude Code's file name. Move the servers to mcp_config.json" },
    { file: "mcp.json", message: "never loaded: mcp.json is read only for Agent Plugins plugins (Codex, Vibe)" },
  ];
  assert.equal(cases.length, ANTIGRAVITY_APPROVED.length, "every approved warning needs an escalation case");
  for (const { file, message } of cases) {
    const report = JSON.stringify({ components: { mcpServers: 1 }, findings: [{ severity: "error", file, message }] });
    assert.deepEqual(antigravityWarnings(report), [`error: ${file}: ${message}`]);
  }
});

test("only Antigravity's run inspects its report, and only Grok's run gets the install check", () => {
  const runs = clientRuns("/repo");
  assert.equal(runs.find((run) => run.bin === "agy")?.inspect, antigravityWarnings);
  assert.ok(runs.filter((run) => run.bin !== "agy").every((run) => run.inspect === undefined));
  assert.equal(runs.find((run) => run.bin === "grok")?.check, grokInstallCheck);
  assert.ok(runs.filter((run) => run.bin !== "grok").every((run) => run.check === undefined));
});

test("Grok inspect must list exactly one MCP server: shapediver-local from plugin shapediver", () => {
  const server = (name: string, plugin: string | null = "shapediver"): unknown => ({
    name,
    transport: "stdio",
    target: "node",
    source: plugin === null ? { type: "user" } : { type: "plugin", plugin_name: plugin },
  });
  const inspect = (mcpServers: unknown[]): string => JSON.stringify({ mcpServers });
  assert.deepEqual(grokInspectProblems(inspect([server("shapediver-local")])), []);
  assert.match(grokInspectProblems(inspect([])).join(), /0 MCP servers in grok inspect, expected 1/);
  assert.match(grokInspectProblems(inspect([server("shapediver-local"), server("shapediver-local")])).join(), /2 MCP servers/);
  assert.match(grokInspectProblems(inspect([server("shapediver-local"), server("other-server")])).join(), /2 MCP servers/);
  assert.deepEqual(grokInspectProblems(inspect([server("other-server")])), ["no shapediver-local server from plugin shapediver"]);
  assert.deepEqual(grokInspectProblems(inspect([server("shapediver-local", null)])), ["no shapediver-local server from plugin shapediver"]);
  assert.match(grokInspectProblems("not json").join(), /could not read/);
  assert.match(grokInspectProblems("{}").join(), /no mcpServers list/);
});

test("clientEnv drops SHAPEDIVER_ and CLAUDE_PLUGIN_OPTION_ variables in any case, keeps the rest", () => {
  const base = {
    PATH: "/usr/bin",
    HOME: "/Users/x",
    SHAPEDIVER_ACCESS_KEY_SECRET: "a",
    shapediver_access_key_id: "b",
    CLAUDE_PLUGIN_OPTION_ACCESS_KEY_SECRET: "c",
    claude_plugin_option_platform_url: "d",
    CLAUDE_CONFIG_DIR: "/real/config",
  };
  assert.deepEqual(clientEnv({ CLAUDE_CONFIG_DIR: "/tmp/home" }, base), { PATH: "/usr/bin", HOME: "/Users/x", CLAUDE_CONFIG_DIR: "/tmp/home" });
});
