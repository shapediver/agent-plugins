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
/**
 * Generated `.mcp.json`, repository-relative. Claude Code and Grok Build both read it; it carries
 * no `${user_config.*}`, because Grok cannot expand it (Grok delta, open questions).
 */
export const CLAUDE_MCP = `${PLUGIN_DIR}/.mcp.json`;
/** Generated Antigravity MCP configuration (its native `mcp_config.json`), repository-relative. */
export const ANTIGRAVITY_MCP = `${PLUGIN_DIR}/mcp_config.json`;
/** Source Claude hook file, repository-relative. Only the Claude manifest references it. */
export const CLAUDE_HOOKS = `${PLUGIN_DIR}/client-hooks/claude/hooks.json`;
/** Generated MCP Bundle manifest for Claude Desktop, repository-relative (outside the plugin). */
export const MCPB_MANIFEST = "packaging/mcpb/manifest.json";
/** Per-client override files, repository-relative. */
export const OVERRIDES_DIR = "tools/build/overrides";
/** Vendored JSON schemas, repository-relative. */
export const SCHEMAS_DIR = "tools/build/schemas";
