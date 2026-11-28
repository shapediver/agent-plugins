// `npm run validate:clients`: runs each client's own validator on the plugin
// and the marketplace. Claude Code is required; `agy` and `grok` run only when
// installed and are reported as skipped otherwise, unless named with
// `--require agy,grok` (release checks): then a missing CLI fails the run.
// Antigravity's `--json` report is read as well: any finding fails the run
// except the approved warnings in ANTIGRAVITY_APPROVED (WP4: no unapproved
// warning, and an approved finding at severity error still fails).
// Grok's plugin is also installed into a fresh HOME and inspected (its MCP servers).
// `--strict` is not used, because it also fails on the approved precedence warning.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PLUGIN_DIR, REPO_ROOT } from "./paths.ts";

interface ClientRun {
  readonly label: string;
  readonly bin: string;
  readonly args: readonly string[];
  readonly cwd: string;
  /** When true, a missing binary fails the run instead of skipping it. */
  readonly required: boolean;
  /** Extra problems found in the validator's output, for validators with a machine-readable report. */
  readonly inspect?: (stdout: string) => string[];
  /** Extra checks after a passing validate, given the run's cwd; returns problems. */
  readonly check?: (cwd: string) => string[];
}

const CHECK_TIMEOUT_MS = 120_000;

/**
 * Environment for a client process: the caller's variables, minus any whose upper-cased name
 * starts with SHAPEDIVER_ or CLAUDE_PLUGIN_OPTION_ (so a developer's own keys never reach a
 * check), plus `extra`.
 */
export function clientEnv(extra: Record<string, string> = {}, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(base)) {
    const upper = name.toUpperCase();
    if (value === undefined || upper.startsWith("SHAPEDIVER_") || upper.startsWith("CLAUDE_PLUGIN_OPTION_")) continue;
    env[name] = value;
  }
  return { ...env, ...extra };
}

/**
 * Findings that are part of the design (agy 1.5.17, 2026-11-28). Our package has a root
 * `plugin.json` for the Agent Plugins clients and `.antigravity-plugin/plugin.json` for
 * Antigravity; agy reads the second and reports the first as ignored. Antigravity takes its
 * MCP servers from `mcp_config.json`, so it reports the other clients' MCP files as never
 * loaded: `.mcp.json` (Claude Code, Grok Build) and `mcp.json` (Codex, Vibe).
 * These approvals cover warnings only; the same finding at severity error fails.
 */
export const ANTIGRAVITY_APPROVED: readonly { file: string; message: RegExp }[] = [
  { file: "plugin.json", message: /^ignored: \.antigravity-plugin\/plugin\.json takes precedence$/ },
  { file: ".mcp.json", message: /^never loaded: this is Claude Code's file name\. Move the servers to mcp_config\.json$/ },
  { file: "mcp.json", message: /^never loaded: mcp\.json is read only for Agent Plugins plugins\b/ },
];

/** MCP servers Antigravity must load: exactly `shapediver-local`, from `mcp_config.json`. */
export const ANTIGRAVITY_MCP_SERVERS = 1;

/**
 * Unapproved findings in `agy plugin validate --json` output. agy 1.5.17 prints
 * `{"manifest", "components", "findings": [{"severity", "file", "message"}]}`; a top-level
 * `warnings` array and `diagnostics`/`issues` entries are read too. Unreadable output is a
 * problem rather than a pass.
 */
export function antigravityWarnings(stdout: string): string[] {
  let report: unknown;
  try {
    report = JSON.parse(stdout);
  } catch {
    return ["could not read the --json output of agy plugin validate"];
  }
  if (typeof report !== "object" || report === null) return ["agy plugin validate --json printed no JSON object"];
  const root = report as Record<string, unknown>;
  const found: string[] = [];
  const text = (item: unknown): string => (typeof item === "string" ? item : JSON.stringify(item));
  const components = typeof root.components === "object" && root.components !== null ? (root.components as Record<string, unknown>) : {};
  if (components.mcpServers !== ANTIGRAVITY_MCP_SERVERS) {
    found.push(`error: agy loads ${JSON.stringify(components.mcpServers ?? null)} MCP servers, expected ${ANTIGRAVITY_MCP_SERVERS} (shapediver-local from mcp_config.json)`);
  }
  if (Array.isArray(root.warnings)) found.push(...root.warnings.map((item) => `warning: ${text(item)}`));
  for (const key of ["findings", "diagnostics", "issues"]) {
    const list = root[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const entry = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
      const level = String(entry.severity ?? entry.level ?? "").toLowerCase();
      if (level !== "warning" && level !== "warn" && level !== "error") continue;
      const message = text(entry.message ?? item);
      const file = typeof entry.file === "string" ? entry.file : "";
      // Approvals apply only to the expected warning severity: an error always fails.
      const approved = level !== "error" && ANTIGRAVITY_APPROVED.some((approval) => approval.file === file && approval.message.test(message));
      if (approved) continue;
      found.push(`${level === "error" ? "error" : "warning"}: ${file === "" ? "" : `${file}: `}${message}`);
    }
  }
  return found;
}

/** The MCP server Grok Build must load from the plugin, and no other. */
const GROK_MCP_SERVER = "shapediver-local";
const GROK_PLUGIN = "shapediver";

/** Problems in `grok inspect --json` output: exactly one MCP server, shapediver-local from plugin shapediver. */
export function grokInspectProblems(output: string): string[] {
  let report: unknown;
  try {
    report = JSON.parse(output);
  } catch {
    return ["could not read the --json output of grok inspect"];
  }
  const list = typeof report === "object" && report !== null ? (report as Record<string, unknown>).mcpServers : undefined;
  if (!Array.isArray(list)) return ["grok inspect --json has no mcpServers list"];
  const entries = list.map((item) => (typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {}));
  const problems: string[] = [];
  if (entries.length !== 1) problems.push(`${entries.length} MCP servers in grok inspect, expected 1 (${GROK_MCP_SERVER} from plugin ${GROK_PLUGIN})`);
  const expected = entries.some((entry) => {
    const source = typeof entry.source === "object" && entry.source !== null ? (entry.source as Record<string, unknown>) : {};
    return entry.name === GROK_MCP_SERVER && source.type === "plugin" && source.plugin_name === GROK_PLUGIN;
  });
  if (!expected) problems.push(`no ${GROK_MCP_SERVER} server from plugin ${GROK_PLUGIN}`);
  return problems;
}

/**
 * Installs the plugin into a fresh HOME with `grok plugin install --trust`, then inspects it.
 * The temp HOME keeps the user's Grok configuration out of the check and is removed afterwards.
 */
export function grokInstallCheck(pluginDir: string): string[] {
  const home = mkdtempSync(join(tmpdir(), "sd-grok-"));
  try {
    const options = { cwd: pluginDir, env: clientEnv({ HOME: home }), encoding: "utf8" as const, timeout: CHECK_TIMEOUT_MS };
    const install = spawnSync("grok", ["plugin", "install", pluginDir, "--trust"], options);
    if (install.status !== 0) return [`grok plugin install failed: ${`${install.stdout ?? ""}${install.stderr ?? ""}`.trim()}`];
    const inspect = spawnSync("grok", ["inspect", "--json"], options);
    if (inspect.status !== 0) return [`grok inspect --json failed: ${`${inspect.stdout ?? ""}${inspect.stderr ?? ""}`.trim()}`];
    return grokInspectProblems(inspect.stdout ?? "");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

export function clientRuns(root: string): ClientRun[] {
  const plugin = join(root, PLUGIN_DIR);
  return [
    { label: "claude: plugin", bin: "claude", args: ["plugin", "validate", "--strict", PLUGIN_DIR], cwd: root, required: true },
    { label: "claude: marketplace", bin: "claude", args: ["plugin", "validate", "--strict", "."], cwd: root, required: true },
    { label: "antigravity: plugin", bin: "agy", args: ["plugin", "validate", "--json", "."], cwd: plugin, required: false, inspect: antigravityWarnings },
    { label: "grok: plugin", bin: "grok", args: ["plugin", "validate", "."], cwd: plugin, required: false, check: grokInstallCheck },
  ];
}

function installed(bin: string): boolean {
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8", env: clientEnv() });
  return probe.error === undefined;
}

export function validateClients(root: string, require: readonly string[] = []): number {
  let failures = 0;
  for (const run of clientRuns(root)) {
    if (!installed(run.bin)) {
      if (run.required || require.includes(run.bin)) {
        failures += 1;
        console.log(`FAIL ${run.label}: ${run.bin} is not installed`);
      } else {
        console.log(`skip ${run.label}: skipped, ${run.bin} not installed`);
      }
      continue;
    }
    const proc = spawnSync(run.bin, run.args, { cwd: run.cwd, env: clientEnv(), encoding: "utf8" });
    const passed = proc.status === 0;
    const problems = passed ? [...(run.inspect?.(proc.stdout ?? "") ?? []), ...(run.check?.(run.cwd) ?? [])] : [];
    const ok = passed && problems.length === 0;
    if (!ok) failures += 1;
    console.log(`${ok ? "ok  " : "FAIL"} ${run.label}: ${run.bin} ${run.args.join(" ")}`);
    const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim();
    if (output !== "") console.log(output.replace(/^/gm, "     "));
    for (const problem of problems) console.log(`     ${problem}`);
  }
  return failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { require: { type: "string" } }, strict: true });
  const required = (values.require ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
  process.exitCode = validateClients(REPO_ROOT, required);
}
