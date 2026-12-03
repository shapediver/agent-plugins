# tools/build

Generator and validators. Node 24 runs the TypeScript sources directly; run `npm ci` once.

| Command | What it does |
| --- | --- |
| `npm run build` | Regenerates every generated file (`src/generate.ts`, list in `GENERATED_PATHS`) |
| `npm run check` | Schemas, drift, package rules, MCP config and hooks, secrets, skills lint (`src/checks/`) |
| `node tools/build/src/mcpb.ts` | Assembles `dist/mcpb/` (manifest, built `server/index.mjs`, `assets/icon.png`) and packs `dist/shapediver-<version>.mcpb` with the `mcpb` CLI; prints the install command when the CLI is missing; never signs (M1 releases are not certificate-signed; the release workflow adds SHA-256 sums and a build attestation, D11) |
| `npm run release-check` | Fails while `tools/build/placeholder-assets.txt` lists files or the licence is missing |
| `npm run validate:clients` | `claude plugin validate --strict` on the plugin and the marketplace; `agy` and `grok` validators when installed |
| `npm run schemas:refresh` | Downloads the schemas in `src/schemas.ts` into `schemas/` with a `.meta.json` sidecar (URL, sha256, date) |
| `npm test`, `npm run typecheck` | Unit tests in `test/`, `tsc --noEmit` |

Contract:

- Inputs: `plugins/shapediver/plugin.json`, `plugins/shapediver/mcp.json`, `overrides/<client>.json` (`claude`, `antigravity`, `grok`). The Claude key settings (`userConfig`, `.mcpb` `user_config`, the `${user_config.*}` env mapping) are fixed in `KEY_SETTINGS` in `src/generate.ts`.
- Outputs: the files marked "generated" in the main plan's repository layout, including the root marketplace files and `packaging/mcpb/manifest.json`. Never edit them by hand.
- Hand-written, checked but not generated: `plugins/shapediver/client-hooks/claude/` (exec-form hook, referenced only from the Claude manifest).
- The version comes only from the source `plugin.json`; an override may not set `name` or `version`. Overrides deep-merge over the derived fields (objects merge, arrays replace).
- CI fails when committed outputs differ from a fresh run, then runs each client's validator.
