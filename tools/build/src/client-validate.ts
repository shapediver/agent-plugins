// `npm run validate:clients`: runs each client's own validator on the plugin
// and the marketplace. Claude Code is required; `agy` and `grok` run only when
// installed and are reported as skipped otherwise, unless named with
// `--require agy,grok` (release checks): then a missing CLI fails the run.
// Antigravity's `--json` report is read as well: any finding fails the run
// except the approved ones in ANTIGRAVITY_APPROVED (WP4: no unapproved warning).
// `--strict` is not used, because it also fails on the approved precedence warning.

import { spawnSync } from "node:child_process";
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
}

/**
 * Findings that are part of the design (agy 1.5.17, 2026-11-28). Our package has a root
 * `plugin.json` for the Agent Plugins clients and `.antigravity-plugin/plugin.json` for
 * Antigravity; agy reads the second and reports the first as ignored. Antigravity takes its
 * MCP servers from `mcp_config.json`, so it reports the other clients' MCP files as never
 * loaded: `.mcp.json` (Claude Code, Grok Build) and `mcp.json` (Codex, Vibe).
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
      if (ANTIGRAVITY_APPROVED.some((approved) => approved.file === file && approved.message.test(message))) continue;
      found.push(`${level === "error" ? "error" : "warning"}: ${file === "" ? "" : `${file}: `}${message}`);
    }
  }
  return found;
}

export function clientRuns(root: string): ClientRun[] {
  const plugin = join(root, PLUGIN_DIR);
  return [
    { label: "claude: plugin", bin: "claude", args: ["plugin", "validate", "--strict", PLUGIN_DIR], cwd: root, required: true },
    { label: "claude: marketplace", bin: "claude", args: ["plugin", "validate", "--strict", "."], cwd: root, required: true },
    { label: "antigravity: plugin", bin: "agy", args: ["plugin", "validate", "--json", "."], cwd: plugin, required: false, inspect: antigravityWarnings },
    { label: "grok: plugin", bin: "grok", args: ["plugin", "validate", "."], cwd: plugin, required: false },
  ];
}

function installed(bin: string): boolean {
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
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
    const proc = spawnSync(run.bin, run.args, { cwd: run.cwd, encoding: "utf8" });
    const problems = proc.status === 0 && run.inspect !== undefined ? run.inspect(proc.stdout ?? "") : [];
    const ok = proc.status === 0 && problems.length === 0;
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
