// MCP configuration and client hook rules (main plan, "Architecture" and
// "Repository and package layout"; Claude and Grok Build deltas, section 2):
// - `${user_config.*}` appears only in the Claude manifest (its inline
//   `mcpServers`) and the `.mcpb` manifest; never in the portable `mcp.json`,
//   the shared `.mcp.json` (Grok Build reads it), Antigravity's
//   `mcp_config.json` or any other manifest, because other clients cannot expand it;
// - no `env` or `headers` value in any MCP configuration is a literal secret:
//   under a secret-like name only a `${...}` reference is allowed, and no value
//   may look like a token;
// - hooks: only the Claude manifest declares them, only as paths under
//   `./client-hooks/claude/`, and every command hook there runs in exec form
//   (`command` plus `args`, no shell), so it behaves the same on Windows.

import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { GENERATED_PATHS } from "../generate.ts";
import { isJsonObject } from "../json.ts";
import type { JsonValue } from "../json.ts";
import { ANTIGRAVITY_MCP, CLAUDE_HOOKS, CLAUDE_MCP, MCPB_MANIFEST, PLUGIN_DIR, SOURCE_MANIFEST, SOURCE_MCP } from "../paths.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

export const CLAUDE_MANIFEST = `${PLUGIN_DIR}/.claude-plugin/plugin.json`;
/** The only files that may reference `${user_config.*}`. */
export const USER_CONFIG_ALLOWED = [CLAUDE_MANIFEST, MCPB_MANIFEST];
/** Files whose `env` and `headers` values are checked for literal secrets. */
export const MCP_CONFIGS = [SOURCE_MCP, CLAUDE_MCP, ANTIGRAVITY_MCP, CLAUDE_MANIFEST, MCPB_MANIFEST];
/** Prefix every Claude hook path must start with, relative to the plugin root. */
export const CLAUDE_HOOKS_PREFIX = "./client-hooks/claude/";

const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASSWD|API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|CREDENTIAL|AUTH/i;
/** A value that is one variable reference, optionally after an auth scheme: `${X}`, `Bearer ${X}`. */
const REFERENCE = /^(?:(?:Bearer|Basic|Token) )?\$\{[A-Za-z_][A-Za-z0-9_.]*\}$/;
/** Long token-like literal with letters and digits. */
const TOKEN_LIKE = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9+/=_.~-]{24,}$/;

export async function checkMcpConfig(context: CheckContext): Promise<CheckResult> {
  const out = result("mcp config and hooks");
  const files = [...new Set([SOURCE_MANIFEST, SOURCE_MCP, CLAUDE_HOOKS, ...GENERATED_PATHS])];
  const parsed = new Map<string, JsonValue>();
  for (const file of files) {
    const full = join(context.root, file);
    if (!existsSync(full)) continue;
    const text = readFileSync(full, "utf8");
    if (!USER_CONFIG_ALLOWED.includes(file) && text.includes("${user_config")) {
      out.errors.push(`${file}: references \${user_config.*}; only ${USER_CONFIG_ALLOWED.join(" and ")} may (other clients cannot expand it)`);
    }
    try {
      parsed.set(file, JSON.parse(text) as JsonValue);
    } catch {
      // The package rules report invalid JSON.
    }
  }

  if (!parsed.has(SOURCE_MCP)) out.errors.push(`${SOURCE_MCP}: missing`);
  for (const file of MCP_CONFIGS) {
    const value = parsed.get(file);
    if (value !== undefined) out.errors.push(...literalSecrets(file, value));
  }

  checkHooks(context.root, parsed, out.errors);
  return out;
}

/** Problems with `env` and `headers` values anywhere inside `value`. */
export function literalSecrets(file: string, value: JsonValue, pointer = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => literalSecrets(file, item, `${pointer}/${index}`));
  if (!isJsonObject(value)) return [];
  const problems: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    const here = `${pointer}/${key}`;
    if ((key === "env" || key === "headers") && isJsonObject(child)) {
      for (const [name, setting] of Object.entries(child)) {
        if (typeof setting !== "string") continue;
        const problem = secretProblem(name, setting);
        if (problem !== undefined) problems.push(`${file} ${here}/${name}: ${problem}`);
      }
    } else {
      problems.push(...literalSecrets(file, child, here));
    }
  }
  return problems;
}

/** Why `value` must not be configured under `name`, or undefined when it is fine. Never echoes the value. */
export function secretProblem(name: string, value: string): string | undefined {
  if (value === "" || REFERENCE.test(value)) return undefined;
  if (SECRET_NAME.test(name)) return "secret-like setting must be a single ${...} reference filled by the client or the environment, never a literal";
  if (!value.includes("${") && !value.includes("://") && TOKEN_LIKE.test(value)) return "value looks like a literal credential";
  return undefined;
}

function checkHooks(root: string, parsed: ReadonlyMap<string, JsonValue>, errors: string[]): void {
  for (const [file, value] of parsed) {
    if (!isJsonObject(value) || file === CLAUDE_MANIFEST || file === CLAUDE_HOOKS) continue;
    if ("hooks" in value) errors.push(`${file}: declares "hooks"; only ${CLAUDE_MANIFEST} may, pointing into ${CLAUDE_HOOKS_PREFIX}`);
    const plugins = Array.isArray(value.plugins) ? value.plugins : [];
    for (const [index, entry] of plugins.entries()) {
      if (isJsonObject(entry) && "hooks" in entry) errors.push(`${file} /plugins/${index}: declares "hooks"; marketplace entries must not add hooks`);
    }
  }

  const manifest = parsed.get(CLAUDE_MANIFEST);
  if (!isJsonObject(manifest) || manifest.hooks === undefined) return;
  const entries = Array.isArray(manifest.hooks) ? manifest.hooks : [manifest.hooks];
  for (const entry of entries) {
    if (typeof entry !== "string") {
      errors.push(`${CLAUDE_MANIFEST} /hooks: inline hooks are not allowed; reference a file under ${CLAUDE_HOOKS_PREFIX}`);
      continue;
    }
    const normalized = `./${posix.normalize(entry)}`;
    if (!entry.startsWith(CLAUDE_HOOKS_PREFIX) || !normalized.startsWith(CLAUDE_HOOKS_PREFIX)) {
      errors.push(`${CLAUDE_MANIFEST} /hooks: "${entry}" must be under ${CLAUDE_HOOKS_PREFIX}`);
      continue;
    }
    const file = `${PLUGIN_DIR}/${normalized.slice(2)}`;
    const full = join(root, file);
    if (!existsSync(full)) {
      errors.push(`${CLAUDE_MANIFEST} /hooks: "${entry}" does not exist`);
      continue;
    }
    let hooks: JsonValue;
    try {
      hooks = JSON.parse(readFileSync(full, "utf8")) as JsonValue;
    } catch (error) {
      errors.push(`${file}: not valid JSON: ${String(error)}`);
      continue;
    }
    errors.push(...hookFileProblems(file, hooks));
  }
}

/** Shape problems of a Claude hooks file: the `hooks` wrapper, exec-form command hooks. */
export function hookFileProblems(file: string, value: JsonValue): string[] {
  const events = isJsonObject(value) ? value.hooks : undefined;
  if (!isJsonObject(events)) return [`${file}: must wrap the event map in a top-level "hooks" object`];
  const problems: string[] = [];
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups)) {
      problems.push(`${file} /hooks/${event}: must be an array`);
      continue;
    }
    for (const [groupIndex, group] of groups.entries()) {
      const handlers = isJsonObject(group) && Array.isArray(group.hooks) ? group.hooks : [];
      for (const [index, handler] of handlers.entries()) {
        const where = `${file} /hooks/${event}/${groupIndex}/hooks/${index}`;
        if (!isJsonObject(handler) || handler.type !== "command") continue;
        if (!Array.isArray(handler.args)) problems.push(`${where}: command hooks must use exec form ("command" plus "args") so no shell is involved`);
      }
    }
  }
  return problems;
}
