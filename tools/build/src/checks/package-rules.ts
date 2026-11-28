// Package rules (main plan, "Repository and package layout"):
// - no default-discovery paths at the plugin root, no top-level bin/;
// - every configured path starts with ./ or a plugin-root variable and stays inside the plugin;
// - no symlink inside the plugin resolves outside it;
// - only the entries this milestone ships at the plugin root;
// - one semantic version across the source manifest, every generated manifest, every
//   marketplace entry whose format has a version field, and the .mcpb manifest.
// The .mcpb manifest's paths are relative to the bundle, not the plugin, so only its version is checked here.

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { FORBIDDEN_PLUGIN_PATHS, GENERATED_PATHS, SEMVER } from "../generate.ts";
import { isInside, walkFiles } from "../files.ts";
import { isJsonObject } from "../json.ts";
import type { JsonValue } from "../json.ts";
import { CLAUDE_HOOKS, MCPB_MANIFEST, PLUGIN_DIR, SOURCE_MANIFEST, SOURCE_MCP } from "../paths.ts";
import { result } from "./types.ts";
import type { CheckContext, CheckResult } from "./types.ts";

/** Manifest keys whose string values are always paths. */
const PATH_KEYS = new Set([
  "logo",
  "logoDark",
  "composerIcon",
  "composerIconDark",
  "onboardingSkill",
  "hooks",
  "apps",
  "skills",
  "mcpServers",
  "lspServers",
  "agents",
  "commands",
  "outputStyles",
  "path",
]);

const ROOT_VARIABLES = ["${PLUGIN_ROOT}", "${CLAUDE_PLUGIN_ROOT}"];

/** A whole-value `${user_config.KEY}` reference is a setting, not a path. */
const USER_CONFIG_REFERENCE = /^\$\{user_config\.[A-Za-z_][A-Za-z0-9_]*\}$/;

/** Hand-written files with configured paths, checked like the manifests. */
const SOURCE_CONFIGS = [SOURCE_MCP, CLAUDE_HOOKS];

/** Generated files that must carry the source version. */
const VERSIONED_MANIFESTS = [
  `${PLUGIN_DIR}/.claude-plugin/plugin.json`,
  `${PLUGIN_DIR}/.antigravity-plugin/plugin.json`,
  `${PLUGIN_DIR}/.grok-plugin/plugin.json`,
];
/**
 * Marketplaces whose entry must carry the source version. Codex's marketplace entry has no
 * version field (Codex delta, section 2): Codex reads the version from the plugin itself.
 */
const MARKETPLACES_WITH_VERSION = [".claude-plugin/marketplace.json", ".grok-plugin/marketplace.json"];

/**
 * Everything allowed at the plugin root in this milestone. Anything else (a server bundle,
 * an MCP file, hooks, a later skill's files) fails the check until the plan adds it.
 * M1 adds the server bundle, the MCP files (portable `mcp.json`, the shared `.mcp.json` that
 * Claude Code and Grok Build read, Antigravity's `mcp_config.json`) and Claude's hooks.
 */
export const PLUGIN_ROOT_ENTRIES: ReadonlySet<string> = new Set([
  "plugin.json",
  "mcp.json",
  ".mcp.json",
  "mcp_config.json",
  "server",
  "client-hooks",
  "README.md",
  "PRIVACY.md",
  "LICENSE",
  "skills",
  "assets",
  ".claude-plugin",
  ".antigravity-plugin",
  ".grok-plugin",
]);

export async function checkPackageRules(context: CheckContext): Promise<CheckResult> {
  const out = result("package rules");
  const pluginRoot = join(context.root, PLUGIN_DIR);
  if (!existsSync(pluginRoot)) {
    out.errors.push(`${PLUGIN_DIR}: missing`);
    return out;
  }

  // Forbidden default-discovery paths and a top-level bin/.
  for (const forbidden of FORBIDDEN_PLUGIN_PATHS) {
    const path = join(pluginRoot, forbidden.replace(/\/$/, ""));
    if (exists(path)) out.errors.push(`${PLUGIN_DIR}/${forbidden}: must not exist (clients load it automatically)`);
  }

  // Only the entries this milestone ships, so nothing unplanned is packaged by accident.
  for (const entry of readdirSync(pluginRoot).sort()) {
    if (!PLUGIN_ROOT_ENTRIES.has(entry)) out.errors.push(`${PLUGIN_DIR}/${entry}: not part of the package in this milestone (see PLUGIN_ROOT_ENTRIES)`);
  }

  // Symlinks must stay inside the plugin.
  const realPluginRoot = realpathSync(pluginRoot);
  for (const file of walkFiles(pluginRoot, new Set())) {
    const full = join(pluginRoot, file);
    if (!lstatSync(full).isSymbolicLink()) continue;
    let target: string;
    try {
      target = realpathSync(full);
    } catch {
      out.errors.push(`${PLUGIN_DIR}/${file}: broken symlink`);
      continue;
    }
    if (!isInside(realPluginRoot, target)) out.errors.push(`${PLUGIN_DIR}/${file}: symlink resolves outside the plugin (${target})`);
  }

  // Configured paths and versions.
  const manifests = [SOURCE_MANIFEST, ...SOURCE_CONFIGS, ...GENERATED_PATHS];
  const parsed = new Map<string, JsonValue>();
  for (const manifest of manifests) {
    const file = join(context.root, manifest);
    if (!existsSync(file)) continue;
    try {
      parsed.set(manifest, JSON.parse(readFileSync(file, "utf8")) as JsonValue);
    } catch (error) {
      out.errors.push(`${manifest}: not valid JSON: ${String(error)}`);
    }
  }

  for (const [manifest, value] of parsed) {
    if (manifest === MCPB_MANIFEST) continue;
    const base = manifest.startsWith(`${PLUGIN_DIR}/`) ? pluginRoot : context.root;
    for (const { pointer, path } of configuredPaths(value)) {
      const problem = checkPath(path, base, pluginRoot);
      if (problem !== undefined) out.errors.push(`${manifest} ${pointer}: "${path}" ${problem}`);
    }
  }

  const source = parsed.get(SOURCE_MANIFEST);
  const version = isJsonObject(source) ? source.version : undefined;
  const name = isJsonObject(source) ? source.name : undefined;
  if (typeof version !== "string") {
    out.errors.push(`${SOURCE_MANIFEST}: "version" missing`);
    return out;
  }
  if (!SEMVER.test(version)) out.errors.push(`${SOURCE_MANIFEST}: version ${JSON.stringify(version)} is not a semantic version`);
  for (const [manifest, value] of parsed) {
    if (manifest === SOURCE_MANIFEST || SOURCE_CONFIGS.includes(manifest) || !isJsonObject(value)) continue;
    if (manifest === MCPB_MANIFEST) {
      if (value.version !== version) {
        out.errors.push(`${manifest}: version ${JSON.stringify(value.version ?? null)} differs from ${SOURCE_MANIFEST} (${version})`);
      }
      continue;
    }
    if (manifest.startsWith(`${PLUGIN_DIR}/`)) {
      if (value.version === undefined) {
        if (VERSIONED_MANIFESTS.includes(manifest)) out.errors.push(`${manifest}: "version" missing; expected ${version}`);
      } else if (value.version !== version) {
        out.errors.push(`${manifest}: version ${JSON.stringify(value.version)} differs from ${SOURCE_MANIFEST} (${version})`);
      }
      continue;
    }
    const plugins = Array.isArray(value.plugins) ? value.plugins : [];
    for (const [index, entry] of plugins.entries()) {
      if (!isJsonObject(entry) || entry.name !== name) continue;
      if (entry.version === undefined) {
        if (MARKETPLACES_WITH_VERSION.includes(manifest)) out.errors.push(`${manifest} /plugins/${index}: "version" missing; expected ${version}`);
      } else if (entry.version !== version) {
        out.errors.push(`${manifest} /plugins/${index}: version ${JSON.stringify(entry.version)} differs from ${SOURCE_MANIFEST} (${version})`);
      }
    }
  }
  return out;
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** Every string that is configured as a path: values of PATH_KEYS, or strings that look like relative or variable paths. */
export function configuredPaths(value: JsonValue, pointer = "", key = ""): { pointer: string; path: string }[] {
  if (typeof value === "string") {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || USER_CONFIG_REFERENCE.test(value)) return [];
    const looksLikePath = value.startsWith("./") || value.startsWith("../") || value.startsWith("${");
    return PATH_KEYS.has(key) || looksLikePath ? [{ pointer: pointer || "(root)", path: value }] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => configuredPaths(item, `${pointer}/${index}`, key));
  }
  if (isJsonObject(value)) {
    return Object.entries(value).flatMap(([childKey, child]) => configuredPaths(child, `${pointer}/${childKey}`, childKey));
  }
  return [];
}

/** Returns a problem description, or undefined when the path is fine. */
export function checkPath(path: string, base: string, pluginRoot: string): string | undefined {
  let resolved: string;
  const variable = ROOT_VARIABLES.find((name) => path === name || path.startsWith(`${name}/`));
  if (variable !== undefined) {
    resolved = resolve(pluginRoot, `.${path.slice(variable.length)}`);
  } else if (path.startsWith("./")) {
    resolved = resolve(base, path);
  } else {
    return `must start with ./ or ${ROOT_VARIABLES.join(" or ")}`;
  }
  return isInside(resolve(pluginRoot), resolved) ? undefined : `resolves outside ${PLUGIN_DIR}/`;
}
