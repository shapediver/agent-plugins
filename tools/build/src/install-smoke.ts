// `npm run install:smoke`: installs the plugin from this repository into a
// fresh client home for each client on PATH and checks what the client reports.
// Every run uses its own temp directory (CLAUDE_CONFIG_DIR or CODEX_HOME), which
// is removed at the end, so the user's real client configuration is never read
// or written. Missing clients are reported as skipped.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_DIR, REPO_ROOT } from "./paths.ts";

const PLUGIN_ID = "shapediver@shapediver";
const TIMEOUT_MS = 180_000;

/** Number in a component line such as `Skills (11)`, or undefined when the line is missing. */
export function componentCount(details: string, label: string): number | undefined {
  const value = new RegExp(`\\b${label} \\((\\d+)\\)`).exec(details)?.[1];
  return value === undefined ? undefined : Number(value);
}

/** Problems in `claude plugin details` output; an empty list means the check passes. */
export function claudeDetailsProblems(details: string, expectedSkills: number): string[] {
  const problems: string[] = [];
  const skills = componentCount(details, "Skills");
  if (skills === undefined) problems.push("no Skills (N) line in details");
  else if (skills !== expectedSkills) problems.push(`Skills (${skills}), expected ${expectedSkills}`);
  const hooks = componentCount(details, "Hooks");
  if (hooks === undefined) problems.push("no Hooks (N) line in details");
  else if (hooks !== 0) problems.push(`Hooks (${hooks}), expected 0`);
  return problems;
}

/** Problems in `codex plugin list` output; an empty list means the check passes. */
export function codexListProblems(list: string): string[] {
  const matches = list.split("\n").filter((line) => line.includes(PLUGIN_ID)).length;
  return matches === 1 ? [] : [`${matches} lines name ${PLUGIN_ID}, expected 1`];
}

/** Number of skill folders in the plugin, the expected Claude skill count. */
export function countSkillFolders(root: string): number {
  return readdirSync(join(root, PLUGIN_DIR, "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
}

function installed(bin: string): boolean {
  return spawnSync(bin, ["--version"], { encoding: "utf8" }).error === undefined;
}

function runStep(label: string, bin: string, args: readonly string[], env: NodeJS.ProcessEnv): { ok: boolean; output: string } {
  const proc = spawnSync(bin, args, { cwd: REPO_ROOT, env, encoding: "utf8", timeout: TIMEOUT_MS });
  const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim();
  const ok = proc.status === 0;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${bin} ${args.join(" ")}`);
  if (!ok && output !== "") console.log(output.replace(/^/gm, "     "));
  return { ok, output };
}

function smokeClaude(root: string, home: string): number {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: home };
  if (!runStep("claude: marketplace add", "claude", ["plugin", "marketplace", "add", root], env).ok) return 1;
  if (!runStep("claude: install", "claude", ["plugin", "install", PLUGIN_ID], env).ok) return 1;
  const details = runStep("claude: details", "claude", ["plugin", "details", PLUGIN_ID], env);
  if (!details.ok) return 1;
  const problems = claudeDetailsProblems(details.output, countSkillFolders(root));
  if (problems.length > 0) {
    console.log(`FAIL claude: ${problems.join("; ")}`);
    return 1;
  }
  console.log(`ok   claude: ${countSkillFolders(root)} skills, no hooks`);
  return 0;
}

function smokeCodex(root: string, home: string): number {
  const env = { ...process.env, CODEX_HOME: home };
  if (!runStep("codex: marketplace add", "codex", ["plugin", "marketplace", "add", root], env).ok) return 1;
  const list = runStep("codex: plugin list", "codex", ["plugin", "list"], env);
  if (!list.ok) return 1;
  const problems = codexListProblems(list.output);
  if (problems.length > 0) {
    console.log(`FAIL codex: ${problems.join("; ")}`);
    return 1;
  }
  console.log(`ok   codex: ${PLUGIN_ID} listed once`);
  return 0;
}

const CLIENTS = [
  { label: "claude", bin: "claude", smoke: smokeClaude },
  { label: "codex", bin: "codex", smoke: smokeCodex },
] as const;

export function runInstallSmoke(root: string): number {
  let failures = 0;
  for (const client of CLIENTS) {
    if (!installed(client.bin)) {
      console.log(`skip ${client.label}: not installed`);
      continue;
    }
    const home = mkdtempSync(join(tmpdir(), "sd-smoke-"));
    try {
      failures += client.smoke(root, home);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
  return failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = runInstallSmoke(REPO_ROOT);
}
