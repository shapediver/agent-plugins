// `npm run install:smoke`: installs the plugin from this repository into a
// fresh client home for each client on PATH and checks what the client reports.
// Every run uses its own temp directory (CLAUDE_CONFIG_DIR or CODEX_HOME), which
// is removed at the end, so the user's real client configuration is never read
// or written. Clients get no SHAPEDIVER_* or CLAUDE_PLUGIN_OPTION_* variables.
// Claude gets dummy access key values (never real keys) through stdin, and its
// MCP server must connect; no ShapeDiver account or network is used. Missing
// clients are reported as skipped, unless named with `--require claude,codex`:
// then a missing client fails the run, so a release check cannot pass on skips alone.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { clientEnv } from "./client-validate.ts";
import { PLUGIN_DIR, REPO_ROOT, SOURCE_MANIFEST } from "./paths.ts";

const PLUGIN_ID = "shapediver@shapediver";
const TIMEOUT_MS = 180_000;
/** The plugin's MCP server as `claude mcp list` names it. */
export const CLAUDE_MCP_SERVER = "plugin:shapediver:shapediver-local";
/** Dummy key values for the mapping check. They are not keys; they only need to reach the server. */
const DUMMY_KEY_VALUES = JSON.stringify({ access_key_id: "smoke-dummy-id", access_key_secret: "smoke-dummy-secret" });

/** Number in a component line such as `Skills (11)`, or undefined when the line is missing. */
export function componentCount(details: string, label: string): number | undefined {
  const value = new RegExp(`\\b${label} \\((\\d+)\\)`).exec(details)?.[1];
  return value === undefined ? undefined : Number(value);
}

/**
 * What Claude Code must report from M1: the skills, exactly one hook (the
 * SessionStart status hook from client-hooks/claude/) and exactly one MCP
 * server (`shapediver-local` from the generated `.mcp.json`).
 */
const CLAUDE_EXPECTED = [
  { label: "Skills", name: undefined },
  { label: "Hooks", count: 1, name: "SessionStart" },
  { label: "MCP servers", count: 1, name: "shapediver-local" },
] as const;

/** Problems in `claude plugin details` output; an empty list means the check passes. */
export function claudeDetailsProblems(details: string, expectedSkills: number): string[] {
  const problems: string[] = [];
  for (const expected of CLAUDE_EXPECTED) {
    const want = "count" in expected ? expected.count : expectedSkills;
    const count = componentCount(details, expected.label);
    if (count === undefined) {
      problems.push(`no ${expected.label} (N) line in details`);
      continue;
    }
    if (count !== want) problems.push(`${expected.label} (${count}), expected ${want}`);
    const line = details.split("\n").find((text) => text.includes(`${expected.label} (`)) ?? "";
    if (expected.name !== undefined && count === want && !line.includes(expected.name)) {
      problems.push(`${expected.label} line does not name ${expected.name}`);
    }
  }
  return problems;
}

/**
 * Problems in `claude mcp list` output after the key mapping: exactly one server line, and it is
 * the plugin's shapediver-local server and connected. Lines such as `Checking MCP server health…`
 * are not server lines. Real line (Claude Code 2.1.332):
 * `plugin:shapediver:shapediver-local: node <plugin>/server/index.mjs - ✔ Connected`.
 */
export function claudeMcpListProblems(stdout: string): string[] {
  const entries = stdout.split("\n").flatMap((line) => {
    const name = /^(\S+):\s/.exec(line)?.[1];
    return name === undefined ? [] : [{ name, line }];
  });
  if (entries.length !== 1) return [`${entries.length} MCP server lines in claude mcp list, expected exactly 1 (${CLAUDE_MCP_SERVER})`];
  const entry = entries[0];
  if (entry === undefined) return [`no MCP server line in claude mcp list, expected ${CLAUDE_MCP_SERVER}`];
  const problems: string[] = [];
  if (entry.name !== CLAUDE_MCP_SERVER) problems.push(`claude mcp list shows ${entry.name}, expected ${CLAUDE_MCP_SERVER}`);
  const connected = /✔|Connected/.test(entry.line) && !/✗|Failed|Needs/.test(entry.line);
  if (!connected) problems.push(`${CLAUDE_MCP_SERVER} is not connected: ${entry.line.trim()}`);
  return problems;
}

/** Problems in `codex plugin list` output; an empty list means the check passes. */
export function codexListProblems(list: string, expectInstalled?: { version: string }): string[] {
  const lines = list.split("\n").filter((line) => line.includes(PLUGIN_ID));
  if (lines.length !== 1) return [`${lines.length} lines name ${PLUGIN_ID}, expected 1`];
  if (expectInstalled === undefined) return [];
  const line = lines[0] ?? "";
  const problems: string[] = [];
  if (!/\binstalled, enabled\b/.test(line)) problems.push(`${PLUGIN_ID} is not "installed, enabled": ${line.trim()}`);
  if (!line.includes(` ${expectInstalled.version} `) && !line.trim().endsWith(expectInstalled.version)) {
    problems.push(`${PLUGIN_ID} does not show version ${expectInstalled.version}: ${line.trim()}`);
  }
  return problems;
}

/**
 * Problems in `codex mcp list` output: exactly one server row, named shapediver-local, whose args
 * end with /server/index.mjs and whose Env column has no SHAPEDIVER_ variable. Rows are split on
 * two or more spaces; real row (codex-cli 0.169.0):
 * `shapediver-local  node  <plugin>/server/index.mjs  PLUGIN_DATA=*****, PLUGIN_ROOT=*****  <cwd>  enabled  Unsupported`.
 */
export function codexMcpListProblems(stdout: string): string[] {
  const lines = stdout.split("\n");
  const header = lines.findIndex((line) => /^Name\s{2,}Command\s{2,}Args\s{2,}Env\b/.test(line));
  if (header === -1) return ["codex mcp list printed no server table (no servers?)"];
  const rows = lines.slice(header + 1).map((line) => line.trim()).filter((line) => line !== "");
  if (rows.length !== 1) return [`${rows.length} MCP servers in codex mcp list, expected exactly 1 (shapediver-local)`];
  const row = rows[0] ?? "";
  const fields = row.split(/\s{2,}/);
  if (fields.length !== 7) return [`codex mcp list row does not have the 7 columns: ${row}`];
  const [name, , args, env] = fields;
  const problems: string[] = [];
  if (name !== "shapediver-local") problems.push(`codex mcp list shows ${name}, expected shapediver-local`);
  if (!(args ?? "").endsWith("/server/index.mjs")) problems.push(`shapediver-local args do not end with /server/index.mjs: ${args}`);
  if ((env ?? "").includes("SHAPEDIVER_")) problems.push("shapediver-local Env shows a SHAPEDIVER_ variable");
  return problems;
}

/** The installed plugin root from `codex plugin add` output. */
export function codexInstalledRoot(output: string): string | undefined {
  return /Installed plugin root:\s*(\S.*)$/m.exec(output)?.[1]?.trim();
}

/** Problems in an installed Codex plugin folder: every skill and the onboarding skill must be there. */
export function codexInstallProblems(installedRoot: string, expectedSkills: number, onboardingSkill: string | undefined): string[] {
  const problems: string[] = [];
  const skillsDir = join(installedRoot, "skills");
  const skills = existsSync(skillsDir)
    ? readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(join(skillsDir, entry.name, "SKILL.md"))).length
    : 0;
  if (skills !== expectedSkills) problems.push(`${skills} installed skills, expected ${expectedSkills}`);
  if (onboardingSkill === undefined) problems.push("no onboardingSkill in the source manifest");
  else if (!existsSync(join(installedRoot, onboardingSkill))) problems.push(`onboarding skill ${onboardingSkill} missing in the installed plugin`);
  return problems;
}

function sourceManifest(root: string): { version: string; onboardingSkill?: string } {
  const manifest = JSON.parse(readFileSync(join(root, SOURCE_MANIFEST), "utf8")) as {
    version: string;
    extensions?: { "com.openai"?: { onboardingSkill?: string } };
  };
  const onboarding = manifest.extensions?.["com.openai"]?.onboardingSkill;
  return onboarding === undefined ? { version: manifest.version } : { version: manifest.version, onboardingSkill: onboarding };
}

/** Number of skill folders in the plugin, the expected Claude skill count. */
export function countSkillFolders(root: string): number {
  return readdirSync(join(root, PLUGIN_DIR, "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).length;
}

function installed(bin: string): boolean {
  return spawnSync(bin, ["--version"], { encoding: "utf8", env: clientEnv() }).error === undefined;
}

interface StepOptions {
  readonly env: NodeJS.ProcessEnv;
  /** Working directory; the repository root when omitted. */
  readonly cwd?: string;
  /** Text written to the command's stdin. */
  readonly input?: string;
}

function runStep(label: string, bin: string, args: readonly string[], options: StepOptions): { ok: boolean; output: string } {
  const proc = spawnSync(bin, args, { cwd: options.cwd ?? REPO_ROOT, env: options.env, encoding: "utf8", timeout: TIMEOUT_MS, input: options.input });
  const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim();
  const ok = proc.status === 0;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${bin} ${args.join(" ")}`);
  if (!ok && output !== "") console.log(output.replace(/^/gm, "     "));
  return { ok, output };
}

/**
 * Keychain item in which Claude Code on macOS keeps the secure values of a config folder:
 * "Claude Code-credentials-" plus the first 8 hex digits of the SHA-256 of the folder path
 * (observed with Claude Code 2.1.285, 2026-11-28). The smoke run stores only dummy values
 * there; this removes the item of its own temp folder and nothing else.
 */
export function claudeKeychainService(configDir: string): string {
  return `Claude Code-credentials-${createHash("sha256").update(configDir).digest("hex").slice(0, 8)}`;
}

function removeClaudeKeychainItem(configDir: string): void {
  if (process.platform !== "darwin") return;
  spawnSync("security", ["delete-generic-password", "-s", claudeKeychainService(configDir)], { stdio: "ignore" });
}

function smokeClaude(root: string, home: string): number {
  if (!existsSync(join(root, PLUGIN_DIR, "server", "index.mjs"))) {
    console.log(`FAIL claude: ${PLUGIN_DIR}/server/index.mjs is missing; run npm run build:server first`);
    return 1;
  }
  const env = clientEnv({ CLAUDE_CONFIG_DIR: home });
  if (!runStep("claude: marketplace add", "claude", ["plugin", "marketplace", "add", root], { env }).ok) return 1;
  if (!runStep("claude: install", "claude", ["plugin", "install", PLUGIN_ID], { env }).ok) return 1;
  const details = runStep("claude: details", "claude", ["plugin", "details", PLUGIN_ID], { env });
  if (!details.ok) return 1;
  const problems = claudeDetailsProblems(details.output, countSkillFolders(root));
  if (problems.length > 0) {
    console.log(`FAIL claude: ${problems.join("; ")}`);
    return 1;
  }
  try {
    if (!runStep("claude: configure", "claude", ["plugin", "configure", PLUGIN_ID, "--values-stdin"], { env, input: DUMMY_KEY_VALUES }).ok) return 1;
    // Run outside the repository, so no project-scoped MCP file adds servers to the list.
    const list = runStep("claude: mcp list", "claude", ["mcp", "list"], { env, cwd: home });
    if (!list.ok) return 1;
    const mcp = claudeMcpListProblems(list.output);
    if (mcp.length > 0) {
      console.log(`FAIL claude: ${mcp.join("; ")}`);
      return 1;
    }
  } finally {
    // The dummy secret may be stored under a name derived from this temp directory; remove the plugin again.
    runStep("claude: uninstall", "claude", ["plugin", "uninstall", PLUGIN_ID], { env });
    removeClaudeKeychainItem(home);
  }
  console.log(`ok   claude: ${countSkillFolders(root)} skills, SessionStart hook, ${CLAUDE_MCP_SERVER} connected with the key mapping`);
  return 0;
}

function smokeCodex(root: string, home: string): number {
  const env = clientEnv({ CODEX_HOME: home });
  const manifest = sourceManifest(root);
  if (!runStep("codex: marketplace add", "codex", ["plugin", "marketplace", "add", root], { env }).ok) return 1;
  const before = runStep("codex: plugin list", "codex", ["plugin", "list"], { env });
  if (!before.ok) return 1;
  const listed = codexListProblems(before.output);
  if (listed.length > 0) {
    console.log(`FAIL codex: ${listed.join("; ")}`);
    return 1;
  }
  const add = runStep("codex: install", "codex", ["plugin", "add", PLUGIN_ID], { env });
  if (!add.ok) return 1;
  const after = runStep("codex: plugin list", "codex", ["plugin", "list"], { env });
  if (!after.ok) return 1;
  const mcpList = runStep("codex: mcp list", "codex", ["mcp", "list"], { env });
  if (!mcpList.ok) return 1;
  const installedRoot = codexInstalledRoot(add.output);
  const problems = [
    ...codexListProblems(after.output, { version: manifest.version }),
    ...(installedRoot === undefined ? ["codex plugin add printed no installed plugin root"] : codexInstallProblems(installedRoot, countSkillFolders(root), manifest.onboardingSkill)),
    ...codexMcpListProblems(mcpList.output),
  ];
  if (problems.length > 0) {
    console.log(`FAIL codex: ${problems.join("; ")}`);
    return 1;
  }
  console.log(`ok   codex: ${PLUGIN_ID} listed once, installed ${manifest.version} with ${countSkillFolders(root)} skills, the onboarding skill and shapediver-local`);
  return 0;
}

const CLIENTS = [
  { label: "claude", bin: "claude", smoke: smokeClaude },
  { label: "codex", bin: "codex", smoke: smokeCodex },
] as const;

export function runInstallSmoke(root: string, required: readonly string[] = []): number {
  const unknown = required.filter((name) => !CLIENTS.some((client) => client.label === name));
  if (unknown.length > 0) throw new Error(`--require: unknown client(s) ${unknown.join(", ")}; known: ${CLIENTS.map((client) => client.label).join(", ")}`);
  let failures = 0;
  for (const client of CLIENTS) {
    if (!installed(client.bin)) {
      if (required.includes(client.label)) {
        console.log(`FAIL ${client.label}: not installed, but required`);
        failures += 1;
      } else {
        console.log(`skip ${client.label}: not installed`);
      }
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
  const { values } = parseArgs({ options: { require: { type: "string" } }, strict: true });
  const required = (values.require ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
  process.exitCode = runInstallSmoke(REPO_ROOT, required);
}
