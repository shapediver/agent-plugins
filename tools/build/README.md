# tools/build

Generator and validators. Node 24 runs the TypeScript sources directly; run `npm ci` once.

| Command | What it does |
| --- | --- |
| `npm run build` | Regenerates every generated file (`src/generate.ts`, list in `GENERATED_PATHS`) |
| `npm run check` | Schemas, drift, package rules, secrets, skills lint (`src/checks/`) |
| `npm run release-check` | Fails while `plugins/shapediver/assets/PLACEHOLDERS` lists files or the licence is missing |
| `npm run validate:clients` | `claude plugin validate --strict` on the plugin and the marketplace; `agy` and `grok` validators when installed |
| `npm run schemas:refresh` | Downloads the schemas in `src/schemas.ts` into `schemas/` with a `.meta.json` sidecar (URL, sha256, date) |
| `npm test`, `npm run typecheck` | Unit tests in `test/`, `tsc --noEmit` |

Contract:

- Inputs: `plugins/shapediver/plugin.json`, `overrides/<client>.json` (`claude`, `antigravity`, `grok`); from M1 also `plugins/shapediver/mcp.json`.
- Outputs: the files marked "generated" in the main plan's repository layout, including the root marketplace files. Never edit them by hand.
- The version comes only from the source `plugin.json`; an override may not set `name` or `version`. Overrides deep-merge over the derived fields (objects merge, arrays replace).
- CI fails when committed outputs differ from a fresh run, then runs each client's validator.
