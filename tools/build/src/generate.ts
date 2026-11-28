// Generator: derives every client manifest, client MCP configuration and
// marketplace file from the source manifest `plugins/shapediver/plugin.json`,
// the source MCP configuration `plugins/shapediver/mcp.json` and
// `tools/build/overrides/<client>.json`. See docs/plan/m0-implementation.md (WP2),
// M1 in the main plan and section 2 of each client delta.

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, posix } from "node:path";
import { deepMerge, getPath, isJsonObject, orderKeys, readJsonObject, toJsonText } from "./json.ts";
import type { JsonObject, JsonValue } from "./json.ts";
import {
  CLAUDE_HOOKS,
  ANTIGRAVITY_MCP,
  CLAUDE_MCP,
  MCPB_MANIFEST,
  OVERRIDES_DIR,
  PLUGIN_DIR,
  SOURCE_MANIFEST,
  SOURCE_MCP,
} from "./paths.ts";

/** Clients that may have an override file in `tools/build/overrides/`. */
export const OVERRIDE_CLIENTS = ["claude", "antigravity", "grok"] as const;
export type OverrideClient = (typeof OVERRIDE_CLIENTS)[number];

export interface GeneratorInputs {
  /** Parsed `plugins/shapediver/plugin.json`. */
  readonly source: JsonObject;
  /** Parsed `plugins/shapediver/mcp.json` (Agent Plugins MCP configuration). */
  readonly mcp: JsonObject;
  /** Parsed override files; a missing file is an empty object. */
  readonly overrides: Readonly<Partial<Record<OverrideClient, JsonObject>>>;
}

/** Marketplace identity shared by every client that has marketplaces. */
const MARKETPLACE = {
  name: "shapediver",
  displayName: "ShapeDiver",
  description: "ShapeDiver's plugin for AI assistants: skills for building with ShapeDiver.",
} as const;

/** Codex marketplace policy. M0 has no account access, so authentication waits for first use. */
const CODEX_POLICY = { installation: "AVAILABLE", authentication: "ON_USE" } as const;

/** The local stdio server (main plan, fixed names). */
export const LOCAL_SERVER = "shapediver-local";

/** Plugin-root variable of the portable `mcp.json`; Codex, Vibe and Antigravity expand it. */
const PORTABLE_ROOT = "${PLUGIN_ROOT}";
/**
 * Claude Code does not expand `${PLUGIN_ROOT}` (Claude delta, section 2). Grok Build expands
 * `${CLAUDE_PLUGIN_ROOT}` too, so the shared `.mcp.json` uses it.
 */
const CLAUDE_ROOT = "${CLAUDE_PLUGIN_ROOT}";
/** MCP Bundle: absolute path of the unpacked bundle. */
const MCPB_ROOT = "${__dirname}";

/** Server entry point, relative to the plugin root and to the `.mcpb` bundle root. */
export const SERVER_ENTRY = "server/index.mjs";
export const DEFAULT_PLATFORM_URL = "https://app.shapediver.com";
/** Bundle icon; MCP Bundles require PNG. `tools/build/src/mcpb.ts` copies it from `assets/icon.png`. */
export const MCPB_ICON = "icon.png";

/** One value Claude asks for in its own secure prompt (method A, M1–M2), and the server variable it fills. */
export interface KeySetting {
  readonly key: string;
  readonly variable: string;
  readonly title: string;
  readonly description: string;
  readonly sensitive: boolean;
  /** Required in the `.mcpb` dialog. Claude Code keeps every field optional so the skills work without an account. */
  readonly requiredInBundle: boolean;
  /** Appended to the description where the field is optional (Claude Code). */
  readonly optionalNote?: string;
  readonly default?: string;
}

/**
 * Shared by the Claude Code `userConfig` and the Claude Desktop `.mcpb`
 * `user_config`, so both prompts use the same keys. From M3 the generated files
 * stop passing these values to `shapediver-local` (main plan, M3).
 */
export const KEY_SETTINGS: readonly KeySetting[] = [
  {
    key: "access_key_id",
    variable: "SHAPEDIVER_ACCESS_KEY_ID",
    title: "ShapeDiver access key ID",
    description:
      "ID of the access key you created for AI assistants in your ShapeDiver account. Enter it only in this dialog, never in a chat.",
    sensitive: false,
    requiredInBundle: true,
    optionalNote: "Leave it empty to use the skills without account access.",
  },
  {
    key: "access_key_secret",
    variable: "SHAPEDIVER_ACCESS_KEY_SECRET",
    title: "ShapeDiver access key secret",
    description:
      "Secret of the same access key. Enter it only in this dialog, never in a chat; it is kept in your system's secure storage and passed only to the local ShapeDiver server.",
    sensitive: true,
    requiredInBundle: true,
  },
  {
    key: "platform_url",
    variable: "SHAPEDIVER_PLATFORM_URL",
    title: "ShapeDiver platform URL",
    description: `Optional. Keep ${DEFAULT_PLATFORM_URL} unless ShapeDiver gave you another platform URL.`,
    sensitive: false,
    requiredInBundle: false,
    default: DEFAULT_PLATFORM_URL,
  },
];

/** Claude's hook file, referenced only from the Claude manifest (never `hooks/hooks.json`). */
export const CLAUDE_HOOKS_REF = `./${CLAUDE_HOOKS.slice(PLUGIN_DIR.length + 1)}`;

/** Plugin-root paths that several clients load automatically; the generator never writes them. */
export const FORBIDDEN_PLUGIN_PATHS = ["hooks/hooks.json", "agents/", "commands/", "rules/", "bin/"] as const;

interface OutputSpec {
  /** Repository-relative POSIX path. */
  readonly path: string;
  readonly render: (inputs: GeneratorInputs) => JsonObject;
}

// One entry per generated file.
const OUTPUTS: readonly OutputSpec[] = [
  { path: `${PLUGIN_DIR}/.claude-plugin/plugin.json`, render: renderClaudePlugin },
  { path: CLAUDE_MCP, render: renderClaudeMcp },
  { path: ".claude-plugin/marketplace.json", render: renderClaudeMarketplace },
  { path: ".agents/plugins/marketplace.json", render: renderCodexMarketplace },
  { path: `${PLUGIN_DIR}/.antigravity-plugin/plugin.json`, render: renderAntigravityPlugin },
  { path: `${PLUGIN_DIR}/.grok-plugin/plugin.json`, render: renderGrokPlugin },
  { path: ".grok-plugin/marketplace.json", render: renderGrokMarketplace },
  { path: ANTIGRAVITY_MCP, render: renderAntigravityMcp },
  { path: MCPB_MANIFEST, render: renderMcpbManifest },
];

/** Every path the generator writes, repository-relative. Used by the drift check. */
export const GENERATED_PATHS: readonly string[] = OUTPUTS.map((output) => output.path);

// ---------------------------------------------------------------------------
// Renderers

function renderClaudePlugin(inputs: GeneratorInputs): JsonObject {
  identity(inputs.source);
  const derived = pick(inputs.source, ["name", "version", "description", "author", "homepage", "repository", "license"]);
  derived.userConfig = keySettingsConfig({ bundle: false });
  derived.mcpServers = claudeServers(inputs);
  derived.hooks = CLAUDE_HOOKS_REF;
  return orderKeys(applyOverride(derived, inputs.overrides.claude, "claude"), [
    "name",
    "displayName",
    "version",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
    "userConfig",
    "mcpServers",
    "hooks",
  ]);
}

/**
 * Claude Code `userConfig` (bundle false) or `.mcpb` `user_config` (bundle true).
 * Both accept type, title, description, required, default and sensitive.
 */
function keySettingsConfig(options: { bundle: boolean }): JsonObject {
  const config: JsonObject = {};
  for (const setting of KEY_SETTINGS) {
    const optional = !options.bundle || !setting.requiredInBundle;
    const description = optional && setting.optionalNote !== undefined ? `${setting.description} ${setting.optionalNote}` : setting.description;
    const option: JsonObject = { type: "string", title: setting.title, description };
    if (options.bundle) option.required = setting.requiredInBundle;
    if (setting.sensitive) option.sensitive = true;
    if (setting.default !== undefined) option.default = setting.default;
    config[setting.key] = option;
  }
  return config;
}

/** `${user_config.<key>}` for every key setting, keyed by the server variable. */
function userConfigEnv(): JsonObject {
  const env: JsonObject = {};
  for (const setting of KEY_SETTINGS) env[setting.variable] = `\${user_config.${setting.key}}`;
  return env;
}

/**
 * Claude's servers, inline in `.claude-plugin/plugin.json`: the portable servers with
 * `${CLAUDE_PLUGIN_ROOT}`; the local server gets the key settings (M1–M2). Claude Code starts
 * this entry and not the `.mcp.json` entry of the same name (checked with Claude Code 2.1.285,
 * 2026-11-28: one `shapediver-local`, with the key settings).
 */
function claudeServers(inputs: GeneratorInputs): JsonObject {
  const servers = mcpServers(inputs.mcp, CLAUDE_ROOT, { keepType: true });
  const local = localServer(servers);
  local.env = { ...(isJsonObject(local.env) ? local.env : {}), ...userConfigEnv() };
  return servers;
}

/**
 * `.mcp.json`: the portable servers with `${CLAUDE_PLUGIN_ROOT}` and no key settings. Grok Build
 * loads it, because it reads the root `plugin.json` and never `.grok-plugin/plugin.json`
 * (grok 1.0.92, 2026-11-28); Claude Code reads it too, but starts the manifest's entry instead.
 */
function renderClaudeMcp(inputs: GeneratorInputs): JsonObject {
  return { mcpServers: mcpServers(inputs.mcp, CLAUDE_ROOT, { keepType: true }) };
}

/**
 * Antigravity's `mcp_config.json`: agy reads `.antigravity-plugin/plugin.json`, which wins over the
 * root `plugin.json`, and then loads MCP servers only from `mcp_config.json` (agy 1.5.17,
 * 2026-11-28). It expands `${PLUGIN_ROOT}`. No key settings: Antigravity's plugin variables are
 * not documented as masked or stored securely, so it gets no account access before M3.
 */
function renderAntigravityMcp(inputs: GeneratorInputs): JsonObject {
  return { mcpServers: mcpServers(inputs.mcp, PORTABLE_ROOT, { keepType: false }) };
}

/**
 * Copies the source servers with `${PLUGIN_ROOT}` rewritten to a client's root
 * variable. Before M3 there are only stdio servers; a remote server needs a
 * per-client transport mapping first, so the generator refuses it until then.
 */
function mcpServers(mcp: JsonObject, root: string, options: { keepType: boolean }): JsonObject {
  const servers = mcp.mcpServers;
  if (!isJsonObject(servers)) throw new Error(`${SOURCE_MCP}: "mcpServers" must be an object`);
  const result: JsonObject = {};
  for (const [name, server] of Object.entries(servers)) {
    if (!isJsonObject(server)) throw new Error(`${SOURCE_MCP}: server "${name}" must be an object`);
    if (server.type !== "stdio") {
      throw new Error(
        `${SOURCE_MCP}: server "${name}" has type ${JSON.stringify(server.type ?? null)}; the generator maps only stdio servers until M3`,
      );
    }
    const copy: JsonObject = {};
    for (const [key, value] of Object.entries(server)) {
      if (key === "type" && !options.keepType) continue;
      copy[key] = rewriteRoot(value, root);
    }
    result[name] = copy;
  }
  return result;
}

function localServer(servers: JsonObject): JsonObject {
  const local = servers[LOCAL_SERVER];
  if (!isJsonObject(local)) throw new Error(`${SOURCE_MCP}: server "${LOCAL_SERVER}" is required`);
  return local;
}

function rewriteRoot(value: JsonValue, root: string): JsonValue {
  if (typeof value === "string") return value.replaceAll(PORTABLE_ROOT, root);
  if (Array.isArray(value)) return value.map((item) => rewriteRoot(item, root));
  if (isJsonObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewriteRoot(item, root)]));
  return value;
}

/**
 * MCP Bundle manifest 0.3 for Claude Desktop (github.com/modelcontextprotocol/mcpb,
 * MANIFEST.md): the local server bundled at `server/index.mjs` and run with the
 * Node runtime Desktop ships; the key settings appear in Desktop's install
 * dialog. `tools/build/src/mcpb.ts` assembles and packs the bundle.
 */
function renderMcpbManifest(inputs: GeneratorInputs): JsonObject {
  const source = identity(inputs.source);
  const local = localServer(mcpServers(inputs.mcp, MCPB_ROOT, { keepType: false }));
  const args = Array.isArray(local.args) ? local.args : [];
  if (local.command !== "node" || args[0] !== `${MCPB_ROOT}/${SERVER_ENTRY}`) {
    throw new Error(`${SOURCE_MCP}: "${LOCAL_SERVER}" must run node ${PORTABLE_ROOT}/${SERVER_ENTRY} to be packed as .mcpb`);
  }
  // The bundle is the local server only, so it carries the server's fixed name; `shapediver`
  // is reserved for the M3 remote server (main plan, fixed names; M1 plan, WP7).
  const manifest: JsonObject = {
    manifest_version: "0.3",
    name: LOCAL_SERVER,
    display_name: displayName(inputs),
    version: source.version,
  };
  if (typeof inputs.source.description === "string") manifest.description = inputs.source.description;
  manifest.author = marketplaceOwner(inputs.source);
  if (typeof inputs.source.homepage === "string") manifest.homepage = inputs.source.homepage;
  if (typeof inputs.source.repository === "string") manifest.repository = { type: "git", url: inputs.source.repository };
  if (typeof inputs.source.license === "string") manifest.license = inputs.source.license;
  if (Array.isArray(inputs.source.keywords)) manifest.keywords = structuredClone(inputs.source.keywords);
  manifest.icon = MCPB_ICON;
  manifest.server = {
    type: "node",
    entry_point: SERVER_ENTRY,
    mcp_config: {
      command: "node",
      args: structuredClone(args),
      env: { ...(isJsonObject(local.env) ? local.env : {}), ...userConfigEnv() },
    },
  };
  manifest.compatibility = { runtimes: { node: ">=20.0.0" } };
  manifest.user_config = keySettingsConfig({ bundle: true });
  return manifest;
}

/** The Claude override's display name, else the marketplace display name. */
function displayName(inputs: GeneratorInputs): string {
  const fromOverride = inputs.overrides.claude?.displayName;
  return typeof fromOverride === "string" && fromOverride !== "" ? fromOverride : MARKETPLACE.displayName;
}

function renderClaudeMarketplace(inputs: GeneratorInputs): JsonObject {
  const source = identity(inputs.source);
  const entry: JsonObject = { name: source.name, source: `./${PLUGIN_DIR}` };
  if (typeof inputs.source.description === "string") entry.description = inputs.source.description;
  entry.version = source.version;
  // claude.ai shows the entry's category as the plugin's label and picks its own labels without one
  // (Claude delta, section 3). Same source value as Codex and Grok, lower-cased as in Grok.
  const category = getPath(inputs.source, ["extensions", "com.openai", "interface", "category"]);
  if (typeof category === "string" && category !== "") entry.category = category.toLowerCase();
  return {
    name: MARKETPLACE.name,
    owner: marketplaceOwner(inputs.source),
    metadata: { description: MARKETPLACE.description },
    plugins: [entry],
  };
}

function renderCodexMarketplace(inputs: GeneratorInputs): JsonObject {
  const source = identity(inputs.source);
  const category = getPath(inputs.source, ["extensions", "com.openai", "interface", "category"]);
  if (typeof category !== "string" || category === "") {
    throw new Error(`${SOURCE_MANIFEST}: extensions["com.openai"].interface.category is required for the Codex marketplace`);
  }
  return {
    name: MARKETPLACE.name,
    interface: { displayName: MARKETPLACE.displayName },
    plugins: [
      {
        name: source.name,
        source: { source: "local", path: `./${PLUGIN_DIR}` },
        policy: { ...CODEX_POLICY },
        category,
      },
    ],
  };
}

function renderAntigravityPlugin(inputs: GeneratorInputs): JsonObject {
  const source = identity(inputs.source);
  const derived: JsonObject = {
    name: source.name,
    version: source.version,
    ...pick(inputs.source, ["description", "author", "homepage", "repository", "license", "keywords"]),
  };
  const merged = applyOverride(derived, inputs.overrides.antigravity, "antigravity");
  return orderKeys(merged, [
    "name",
    "displayName",
    "version",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
    "keywords",
    "logo",
    "suggestedPrompts",
  ]);
}

/**
 * Grok's own manifest, metadata only. Grok reads the root `plugin.json` first, so it does not
 * read this file while that exists (grok 1.0.92, 2026-11-28); it stays as Grok's layer from M0
 * and carries no MCP override (Grok takes its servers from `.mcp.json`).
 */
function renderGrokPlugin(inputs: GeneratorInputs): JsonObject {
  identity(inputs.source);
  const derived = pick(inputs.source, ["name", "version", "description"]);
  return orderKeys(applyOverride(derived, inputs.overrides.grok, "grok"), ["name", "version", "description"]);
}

/** Grok Build marketplace for self-hosted installs (Grok Build delta, section 2). */
function renderGrokMarketplace(inputs: GeneratorInputs): JsonObject {
  const source = identity(inputs.source);
  const owner = marketplaceOwner(inputs.source);
  const entry: JsonObject = { name: source.name, version: source.version };
  if (typeof inputs.source.description === "string") entry.description = inputs.source.description;
  const category = getPath(inputs.source, ["extensions", "com.openai", "interface", "category"]);
  if (typeof category === "string" && category !== "") entry.category = category.toLowerCase();
  entry.author = pick(owner, ["name"]);
  entry.source = { type: "local", path: `./${PLUGIN_DIR}` };
  if (typeof inputs.source.homepage === "string") entry.homepage = inputs.source.homepage;
  if (Array.isArray(inputs.source.keywords)) entry.keywords = structuredClone(inputs.source.keywords);
  return {
    name: MARKETPLACE.name,
    description: MARKETPLACE.description,
    owner: pick(owner, ["name", "email"]),
    plugins: [entry],
  };
}

// ---------------------------------------------------------------------------
// Helpers

/** Semantic Versioning 2.0.0 (semver.org), without a leading "v". */
export const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

function identity(source: JsonObject): { name: string; version: string } {
  const { name, version } = source;
  if (typeof name !== "string" || name === "") throw new Error(`${SOURCE_MANIFEST}: "name" must be a non-empty string`);
  if (typeof version !== "string" || !SEMVER.test(version)) {
    throw new Error(`${SOURCE_MANIFEST}: "version" must be a semantic version such as 1.2.3, got ${JSON.stringify(version)}`);
  }
  return { name, version };
}

function pick(source: JsonObject, keys: readonly string[]): JsonObject {
  const result: JsonObject = {};
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined) result[key] = structuredClone(value);
  }
  return result;
}

function marketplaceOwner(source: JsonObject): JsonObject {
  const author = source.author;
  if (!isJsonObject(author) || typeof author.name !== "string") {
    throw new Error(`${SOURCE_MANIFEST}: "author.name" is required for the marketplace owner`);
  }
  return pick(author, ["name", "email", "url"]);
}

/** Merges an override over derived fields; an override may never set `name` or `version`. */
export function applyOverride(derived: JsonObject, override: JsonObject | undefined, client: string): JsonObject {
  if (override === undefined) return derived;
  for (const key of ["name", "version"]) {
    if (key in override) {
      throw new Error(`overrides/${client}.json must not set "${key}"; it comes only from ${SOURCE_MANIFEST}`);
    }
  }
  return deepMerge(derived, override);
}

// ---------------------------------------------------------------------------
// Generation and writing

/** Pure: renders every output. Keys are repository-relative paths. */
export function generate(inputs: GeneratorInputs): Map<string, string> {
  const outputs = new Map<string, string>();
  for (const output of OUTPUTS) {
    outputs.set(output.path, toJsonText(output.render(inputs) as JsonValue));
  }
  return outputs;
}

export function loadInputs(root: string): GeneratorInputs {
  const source = readJsonObject(join(root, SOURCE_MANIFEST));
  const mcp = readJsonObject(join(root, SOURCE_MCP));
  const overridesDir = join(root, OVERRIDES_DIR);
  const overrides: Partial<Record<OverrideClient, JsonObject>> = {};
  if (existsSync(overridesDir)) {
    for (const file of readdirSync(overridesDir).sort()) {
      if (!file.endsWith(".json")) continue;
      const client = file.slice(0, -".json".length);
      if (!isOverrideClient(client)) {
        throw new Error(`${OVERRIDES_DIR}/${file}: unknown client; expected one of ${OVERRIDE_CLIENTS.join(", ")}`);
      }
      overrides[client] = readJsonObject(join(overridesDir, file));
    }
  }
  return { source, mcp, overrides };
}

function isOverrideClient(value: string): value is OverrideClient {
  return (OVERRIDE_CLIENTS as readonly string[]).includes(value);
}

/** Throws when `path` is outside the repository or is a forbidden plugin-root path. */
export function assertAllowedOutputPath(path: string): void {
  const normalized = posix.normalize(path);
  if (isAbsolute(path) || normalized.startsWith("../") || normalized === "..") {
    throw new Error(`refusing to write outside the repository: ${path}`);
  }
  const prefix = `${PLUGIN_DIR}/`;
  if (normalized.startsWith(prefix)) {
    const inPlugin = normalized.slice(prefix.length);
    for (const forbidden of FORBIDDEN_PLUGIN_PATHS) {
      if (forbidden.endsWith("/") ? inPlugin.startsWith(forbidden) || `${inPlugin}/` === forbidden : inPlugin === forbidden) {
        throw new Error(`refusing to write forbidden plugin path ${forbidden} (${path})`);
      }
    }
  }
  if (!GENERATED_PATHS.includes(normalized)) {
    throw new Error(`refusing to write ${path}: not a known generated path`);
  }
}

/**
 * Throws when any existing part of `path` below `root` is a symbolic link, so a write
 * cannot be redirected outside the repository. Checks the file itself and every folder.
 */
export function assertNoSymlinkOnPath(root: string, path: string): void {
  const parts = posix.normalize(path).split("/");
  for (let index = 1; index <= parts.length; index += 1) {
    const partial = parts.slice(0, index).join("/");
    let isLink: boolean;
    try {
      isLink = lstatSync(join(root, partial)).isSymbolicLink();
    } catch {
      return; // does not exist yet: nothing below it exists either
    }
    if (isLink) throw new Error(`refusing to write ${path}: ${partial} is a symbolic link`);
  }
}

/** Writes `outputs` under `root`; unchanged files are left untouched. Returns the paths written. All paths are checked before any write. */
export function writeOutputs(root: string, outputs: ReadonlyMap<string, string>): string[] {
  for (const path of outputs.keys()) {
    assertAllowedOutputPath(path);
    assertNoSymlinkOnPath(root, path);
  }
  const written: string[] = [];
  for (const [path, content] of outputs) {
    const file = join(root, path);
    if (existsSync(file) && readFileSync(file, "utf8") === content) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    written.push(path);
  }
  return written;
}

/** `npm run build`: regenerate every output in place. */
export function build(root: string): string[] {
  return writeOutputs(root, generate(loadInputs(root)));
}
