// Fixed repository paths (main plan, "Repository and package layout").

import { fileURLToPath } from "node:url";

/** Absolute path of the repository root. */
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Plugin package directory, repository-relative. */
export const PLUGIN_DIR = "plugins/shapediver";
/** Source manifest, repository-relative. */
export const SOURCE_MANIFEST = `${PLUGIN_DIR}/plugin.json`;
/** Source MCP configuration (Agent Plugins format), repository-relative. */
export const SOURCE_MCP = `${PLUGIN_DIR}/mcp.json`;
/** Generated Claude MCP configuration, repository-relative. */
export const CLAUDE_MCP = `${PLUGIN_DIR}/.mcp.json`;
/** Generated Grok Build MCP configuration, repository-relative. */
export const GROK_MCP = `${PLUGIN_DIR}/client-config/grok/mcp.json`;
/** Source Claude hook file, repository-relative. Only the Claude manifest references it. */
export const CLAUDE_HOOKS = `${PLUGIN_DIR}/client-hooks/claude/hooks.json`;
/** Generated MCP Bundle manifest for Claude Desktop, repository-relative (outside the plugin). */
export const MCPB_MANIFEST = "packaging/mcpb/manifest.json";
/** Per-client override files, repository-relative. */
export const OVERRIDES_DIR = "tools/build/overrides";
/** Vendored JSON schemas, repository-relative. */
export const SCHEMAS_DIR = "tools/build/schemas";
