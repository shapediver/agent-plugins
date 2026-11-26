// Vendored JSON schemas: which schema validates which file. `npm run
// schemas:refresh` downloads them; the checks only read the vendored copies.

import { MCPB_MANIFEST, PLUGIN_DIR, SOURCE_MANIFEST, SOURCE_MCP } from "./paths.ts";

export interface VendoredSchema {
  /** File name inside tools/build/schemas/. */
  readonly file: string;
  /** Where `npm run schemas:refresh` downloads it from. */
  readonly url: string;
  /** Repository-relative files validated against it. */
  readonly targets: readonly string[];
}

/** Sidecar written next to each schema: `<file>.meta.json`. */
export interface SchemaMeta {
  readonly url: string;
  /** "ok" when the vendored file matches `sha256`; "unresolved" when the last refresh failed. */
  readonly status: "ok" | "unresolved";
  readonly sha256?: string;
  /** Date of the successful download, YYYY-MM-DD. */
  readonly fetched?: string;
  /** Date and error of the last failed refresh. */
  readonly checked?: string;
  readonly error?: string;
}

export const SCHEMAS: readonly VendoredSchema[] = [
  {
    file: "agent-plugins-1.0.0-plugin.schema.json",
    url: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    targets: [SOURCE_MANIFEST],
  },
  {
    file: "antigravity-v1-plugin.schema.json",
    url: "https://antigravity.google/schemas/v1/plugin.json",
    targets: [`${PLUGIN_DIR}/.antigravity-plugin/plugin.json`],
  },
  {
    file: "agent-plugins-1.0.0-mcp.schema.json",
    url: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    targets: [SOURCE_MCP],
  },
  {
    // MCP Bundle manifest 0.3 (draft-07); the repository moved from anthropics/mcpb to modelcontextprotocol/mcpb.
    file: "mcpb-manifest-v0.3.schema.json",
    url: "https://raw.githubusercontent.com/modelcontextprotocol/mcpb/main/schemas/mcpb-manifest-v0.3.schema.json",
    targets: [MCPB_MANIFEST],
  },
];

export function metaFileName(schema: VendoredSchema): string {
  return schema.file.replace(/\.json$/, ".meta.json");
}
