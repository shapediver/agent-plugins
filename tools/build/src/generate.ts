// Generator: derives every client manifest and marketplace file from the
// source manifest `plugins/shapediver/plugin.json` plus
// `tools/build/overrides/<client>.json`. See docs/plan/m0-implementation.md (WP2).

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, posix } from "node:path";
import { deepMerge, getPath, isJsonObject, orderKeys, readJsonObject, toJsonText } from "./json.ts";
import type { JsonObject, JsonValue } from "./json.ts";
import { OVERRIDES_DIR, PLUGIN_DIR, SOURCE_MANIFEST } from "./paths.ts";

/** Clients that may have an override file in `tools/build/overrides/`. */
export const OVERRIDE_CLIENTS = ["claude", "antigravity", "grok"] as const;
export type OverrideClient = (typeof OVERRIDE_CLIENTS)[number];

export interface GeneratorInputs {
  /** Parsed `plugins/shapediver/plugin.json`. */
  readonly source: JsonObject;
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

/** Plugin-root paths that several clients load automatically; the generator never writes them. */
export const FORBIDDEN_PLUGIN_PATHS = ["hooks/hooks.json", "agents/", "commands/", "rules/", "bin/"] as const;

interface OutputSpec {
  /** Repository-relative POSIX path. */
  readonly path: string;
  readonly render: (inputs: GeneratorInputs) => JsonObject;
}

// One entry per generated file. M1 adds `plugins/shapediver/.mcp.json` and
// `plugins/shapediver/client-config/grok/mcp.json` here, rendered from
// `plugins/shapediver/mcp.json`.
const OUTPUTS: readonly OutputSpec[] = [
  { path: `${PLUGIN_DIR}/.claude-plugin/plugin.json`, render: renderClaudePlugin },
  { path: ".claude-plugin/marketplace.json", render: renderClaudeMarketplace },
  { path: ".agents/plugins/marketplace.json", render: renderCodexMarketplace },
  { path: `${PLUGIN_DIR}/.antigravity-plugin/plugin.json`, render: renderAntigravityPlugin },
  { path: `${PLUGIN_DIR}/.grok-plugin/plugin.json`, render: renderGrokPlugin },
];

/** Every path the generator writes, repository-relative. Used by the drift check. */
export const GENERATED_PATHS: readonly string[] = OUTPUTS.map((output) => output.path);

// ---------------------------------------------------------------------------
// Renderers

function renderClaudePlugin(inputs: GeneratorInputs): JsonObject {
  identity(inputs.source);
  const derived = pick(inputs.source, ["name", "version", "description", "author", "homepage", "repository", "license"]);
  return orderKeys(applyOverride(derived, inputs.overrides.claude, "claude"), [
    "name",
    "displayName",
    "version",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
  ]);
}

function renderClaudeMarketplace(inputs: GeneratorInputs): JsonObject {
  const source = identity(inputs.source);
  const entry: JsonObject = { name: source.name, source: `./${PLUGIN_DIR}` };
  if (typeof inputs.source.description === "string") entry.description = inputs.source.description;
  entry.version = source.version;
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
  const merged = applyOverride({ name: source.name }, inputs.overrides.antigravity, "antigravity");
  return orderKeys(merged, ["name", "displayName", "logo", "suggestedPrompts"]);
}

function renderGrokPlugin(inputs: GeneratorInputs): JsonObject {
  identity(inputs.source);
  const derived = pick(inputs.source, ["name", "version", "description"]);
  return orderKeys(applyOverride(derived, inputs.overrides.grok, "grok"), ["name", "version", "description"]);
}

// ---------------------------------------------------------------------------
// Helpers

function identity(source: JsonObject): { name: string; version: string } {
  const { name, version } = source;
  if (typeof name !== "string" || name === "") throw new Error(`${SOURCE_MANIFEST}: "name" must be a non-empty string`);
  if (typeof version !== "string" || version === "") {
    throw new Error(`${SOURCE_MANIFEST}: "version" must be a non-empty string`);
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
  return { source, overrides };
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

/** Writes `outputs` under `root`; unchanged files are left untouched. Returns the paths written. */
export function writeOutputs(root: string, outputs: ReadonlyMap<string, string>): string[] {
  for (const path of outputs.keys()) assertAllowedOutputPath(path);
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
