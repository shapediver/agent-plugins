# shapediver-mcp

TypeScript MCP server behind `shapediver-local` (stdio, M1) and `shapediver` (hosted, M3). See "MCP servers and tools" in the [main plan](../../docs/plan/main-plan.md).

| Command (repository root) | What it does |
| --- | --- |
| `npm run build:server` | Bundles `src/index.ts` with esbuild into `plugins/shapediver/server/index.mjs` (gitignored; the release workflow commits it on the tag) |
| `npm run smoke:server` | Starts the bundle over stdio, lists the 13 tools and calls `whoami` without credentials |
| `npm test`, `npm run typecheck` | Unit tests in `test/` (mocked `fetch`, no network), `tsc --noEmit` |

Runtime: `node index.mjs` starts the stdio server; `node index.mjs status` prints the connection status for a session-start hook. Node 20 or newer.

Where the security rules live:

| Rule | File |
| --- | --- |
| Credentials only from `SHAPEDIVER_*` environment variables; `${...}` counts as absent | `src/credentials.ts` |
| Allowed hosts (`*.shapediver.com`, the platform URL, `127.0.0.1` ports), read-only endpoint allowlists, token scopes | `src/egress.ts` |
| Tokens only sent to the origin they belong to; no redirects | `src/http.ts` |
| Redaction of keys, tokens, tickets and `Authorization` headers | `src/redact.ts`, `src/results.ts` |
| Own models only (user or organization) | `PlatformClient.ownModel` in `src/platform.ts` |
| Size-limited, structured results | `src/results.ts` |
| Local compute: discovery, one request per document, ticket never returned | `src/local/` |

Open items are marked `TODO(platform)` (OAuth client id in `src/config.ts`) and `TODO(grasshopper-plugin)` (discovery file format, capability manifest location).
