# shapediver-mcp

TypeScript MCP server behind `shapediver-local` (stdio, M1) and `shapediver` (hosted, M3). See "MCP servers and tools" in the [main plan](../../docs/plan/main-plan.md).

| Command (repository root) | What it does |
| --- | --- |
| `npm run build:server` | Bundles `src/index.ts` with esbuild into `plugins/shapediver/server/index.mjs` (gitignored; the release workflow commits it on the tag). Also writes `server/THIRD_PARTY_NOTICES.txt` with the licences of the bundled packages |
| `npm run smoke:server` | Starts the bundle over stdio, lists the 13 tools and calls `whoami` without credentials. `SMOKE_NODE` names another Node binary to run the bundle with (CI uses Node 20) |
| `npm test`, `npm run typecheck` | Unit tests in `test/` (mocked `fetch`, no network), `tsc --noEmit` |

Runtime: `node index.mjs` starts the stdio server; `node index.mjs status` prints the connection status for a session-start hook. Node 20 or newer.

Where the security rules live:

| Rule | File |
| --- | --- |
| Credentials only from `SHAPEDIVER_*` environment variables; `${...}` counts as absent | `src/credentials.ts` |
| Allowed hosts (`*.shapediver.com`, the platform URL, `127.0.0.1` ports), read-only endpoint allowlists, token scopes | `src/egress.ts` |
| Platform URL only on ShapeDiver hosts | `src/egress.ts` (`policyFor`) |
| Tokens only sent to the origin they belong to; no redirects | `src/http.ts` |
| Redaction of keys, tokens, tickets and `Authorization` headers: registered secrets, patterns and credential field names, always before any cut | `src/redact.ts`, `src/results.ts` |
| Result limits: string length, array length, 200 fields per object, depth 12, 256 KiB per result; API responses up to 32 MiB | `src/config.ts` (`LIMITS`), `src/results.ts`, `src/http.ts` (`readLimited`) |
| `export_computation_log` writes only the documented record fields, redacted | `src/tools/insights.ts` (`sanitizeLogRecord`) |
| Session origins and referrers: no query, fragment, user info or IP-literal host | `src/analysis/sessions.ts` (`stripUrl`) |
| Own models only (user or organization) | `PlatformClient.ownModel` in `src/platform.ts` |
| Size-limited, structured results | `src/results.ts` |
| Local compute: discovery, one request per document, ticket never returned | `src/local/` |

The OAuth client id in `src/config.ts` is the platform's existing public "Generic application" client. It is not a secret. It still needs one live sign-in to confirm (M1 plan, D7).

Open items marked `TODO(grasshopper-plugin)` remain: the discovery file format and the capability manifest location (`src/local/discovery.ts`, `src/grasshopper/manifest.ts`), and the port range in `src/egress.ts`.

`SHAPEDIVER_LOCAL_DISCOVERY_DIR` is a test override. Pointing it at a folder of discovery files turns local compute on. Users do not set it.

## MCP Inspector check

2026-11-28, `@modelcontextprotocol/inspector` 2.15.0 in CLI mode against the bundle (`node plugins/shapediver/server/index.mjs`, no `SHAPEDIVER_*` variables): `tools/list` returns the 13 tools, each with a description and a JSON input schema; every tool is `readOnlyHint: true`, `destructiveHint: false`, except `export_computation_log` (`readOnlyHint: false`, `idempotentHint: false`, needs `confirm: true`). `resources/list` returns `shapediver://grasshopper/capabilities` and `shapediver://grasshopper/version-notes` (`application/json`); reading one answers `available: false` until the Grasshopper plugin publishes its manifest. `tools/call whoami` answers `connected: false`, `reason: credentials_absent`, with the client-timing message. Rerun after any change to tools or annotations:

```bash
npx --yes @modelcontextprotocol/inspector@2.15.0 --cli node plugins/shapediver/server/index.mjs --method tools/list
```
