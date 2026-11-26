// Bundles the server into plugins/shapediver/server/index.mjs (one file, no
// runtime downloads). The version comes from plugins/shapediver/plugin.json.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const pluginJson = JSON.parse(readFileSync(join(repo, "plugins", "shapediver", "plugin.json"), "utf8")) as { version: string };
const outfile = join(repo, "plugins", "shapediver", "server", "index.mjs");

await build({
  entryPoints: [join(here, "..", "src", "index.ts")],
  outfile,
  bundle: true,
  platform: "node",
  // The plugin requires Node 20 or newer.
  target: "node20",
  format: "esm",
  minify: false,
  sourcemap: false,
  legalComments: "eof",
  define: { __SHAPEDIVER_MCP_VERSION__: JSON.stringify(pluginJson.version) },
  // CommonJS dependencies inside an ESM bundle need a `require`.
  banner: {
    js: [
      "// shapediver-local MCP server, bundled from servers/shapediver-mcp. Generated; do not edit.",
      "import { createRequire as __sdCreateRequire } from 'node:module';",
      "const require = __sdCreateRequire(import.meta.url);",
    ].join("\n"),
  },
  logLevel: "warning",
});

process.stdout.write(`built ${outfile} (version ${pluginJson.version})\n`);
