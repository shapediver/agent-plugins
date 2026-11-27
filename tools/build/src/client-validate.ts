// `npm run validate:clients`: runs each client's own validator on the plugin
// and the marketplace. Claude Code is required; `agy` and `grok` run only when
// installed and are reported as skipped otherwise, unless named with
// `--require agy,grok` (release checks): then a missing CLI fails the run.
// Antigravity's `--json` report is read as well: any warning fails the run
// (WP4: no unapproved warning, such as the multi-tool-repository one).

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
 * Warnings in `agy plugin validate --json` output. The exact report shape is to verify
 * against a real `agy` (not installed where this was written): this accepts a top-level
 * `warnings` array, or `diagnostics`/`issues` entries with a `severity` or `level` of
 * "warning", and treats unreadable output as a problem rather than a pass.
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
  if (Array.isArray(root.warnings)) found.push(...root.warnings.map(text));
  for (const key of ["diagnostics", "issues"]) {
    const list = root[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const entry = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
      const level = String(entry.severity ?? entry.level ?? "").toLowerCase();
      if (level === "warning" || level === "warn") found.push(text(entry.message ?? item));
    }
  }
  return found.map((warning) => `warning: ${warning}`);
}

export function clientRuns(root: string): ClientRun[] {
  const plugin = join(root, PLUGIN_DIR);
  return [
    { label: "claude: plugin", bin: "claude", args: ["plugin", "validate", "--strict", PLUGIN_DIR], cwd: root, required: true },
    { label: "claude: marketplace", bin: "claude", args: ["plugin", "validate", "--strict", "."], cwd: root, required: true },
    { label: "antigravity: plugin", bin: "agy", args: ["plugin", "validate", "--strict", "--json", "."], cwd: plugin, required: false, inspect: antigravityWarnings },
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
