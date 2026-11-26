# ShapeDiver Agent Plugin — Main Plan v0.2

Snapshot of 2026-11-26. From now on this file is the source of truth; change it through pull requests.

## Summary

Ship one plugin package, `shapediver`, from one repository to five AI clients: Claude, OpenAI Codex and ChatGPT, Google Antigravity, Mistral Vibe and xAI Grok Build. The package has a portable core in the Agent Plugins 1.0 format that Codex, Antigravity and Vibe load natively, plus thin generated layers for clients that need their own manifest. Milestones M0 to M2 need no platform changes; M3 (remote connector with OAuth) is the first platform milestone and the only way to give every client the same account connection.

What the research found:

- **One format, mostly.** Agent Plugins 1.0 (steering committee: Amazon, Cursor, Microsoft, OpenAI, Vercel; Google joined in August 2026) standardizes `skills/` and `mcp.json`. Codex, Antigravity and Vibe load it; Claude Code keeps its own `.claude-plugin` format, and Grok Build uses a Claude-like layout.
- **Accounts are the hard part.** The standard has no credential fields, and every client handles API keys differently or not at all. Before M3, account access exists only where the client stores a key in its own secure prompt: Claude Code and Claude Desktop, plus Antigravity if its configuration variables are verified to be masked and stored securely. Codex/ChatGPT, Vibe, Grok Build, Cowork and claude.ai web get no account access until M3 gives every client the same browser sign-in to the hosted server; until then skills, Rhino authoring and local compute still work for them, since those need no account. The ShapeDiver server never stores credentials.
- **The platform is closer to OAuth than assumed.** `/oauth/authorize` and `/oauth/token` already support authorization code + PKCE (S256) and refresh tokens for the Rhino and desktop clients. Clients need discovery metadata, client registration, their redirect URIs and form-encoded token requests on top.
- **Rhino is McNeel's.** Rhino MCP starts Rhino and drives Grasshopper; McNeel's Claude Code plugin is a dependency there, other clients configure it by hand until McNeel publishes an Agent Plugins version.
- **Local compute changes authoring.** The Grasshopper plugin's local compute ([PR #701](https://github.com/shapediver/ShapeDiverGrasshopperPlugin/pull/701), merged into `dev`) serves an open document through the Geometry Backend API on `127.0.0.1`, so authoring can loop locally without uploads, credits or a key.
- **Most content exists.** The ten skills in `shapediver/agent-skills` plus `shapediver-model-stats-report` and `shapediver-react-ui-builder` become the shared skill set.

## How to use these documents

This main plan is the source of truth for everything shared. Each client has a delta document with the same ten sections (status, package layer, install, account connection, Rhino, client-only features, milestones, acceptance tests, open questions, sources):

[Claude](clients/claude-delta.md) · [Codex](clients/codex-delta.md) · [Antigravity](clients/antigravity-delta.md) · [Mistral Vibe](clients/mistral-vibe-delta.md) · [Grok Build](clients/grok-build-delta.md)

Rules for an implementing agent:

1. Build shared behavior from this plan, and client behavior only from that client's delta.
2. A delta overrides this plan for its own client; it never changes how shared files behave for other clients.
3. "To verify" marks an open fact: write a test for it first, then record the result in the delta's open questions.
4. Use the fixed names below verbatim in code, manifests, skills and docs.

| Item | Fixed value |
| --- | --- |
| Plugin and marketplace name | `shapediver` |
| Plugin directory | `plugins/shapediver/` |
| Local MCP server (stdio) | `shapediver-local` |
| Remote MCP server (M3) | `shapediver`, URL `https://mcp.shapediver.com/mcp` (to confirm) |
| Credential variables | `SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET`, `SHAPEDIVER_PLATFORM_URL` |
| Version | One SemVer for the plugin, the server and every manifest |

## Target clients

Wave 1 ships from M0; wave 2 has smoke tests from M0 and joins in M2, once the package format is proven and because both plugin systems are experimental or in beta.

| Client | Wave | Surfaces | Reads from the package | Account: M1 → M3 | Rhino MCP | Delta |
| --- | --- | --- | --- | --- | --- | --- |
| Claude | 1 | Claude Code, Claude Desktop, Cowork, claude.ai web and mobile | Claude layer + `skills/` | `userConfig` / `.mcpb` → connector OAuth | `rhino-mcp@McNeel` dependency; `connector.mcpb` | [Claude](clients/claude-delta.md) |
| OpenAI Codex / ChatGPT | 1 | ChatGPT desktop app, Codex CLI and IDE, ChatGPT web and mobile | Portable core + `extensions.com.openai` | None → OAuth (CIMD) | Manual `config.toml` | [Codex](clients/codex-delta.md) |
| Google Antigravity | 1 | App, CLI, IDE extensions, Antigravity IDE | Portable core + `.antigravity-plugin/plugin.json` | None (config variables if verified) → OAuth | Import or manual config | [Antigravity](clients/antigravity-delta.md) |
| Mistral Vibe | 2 | CLI; Desktop and VS Code to verify | Portable core | None → `/mcp login` | Manual config | [Vibe](clients/mistral-vibe-delta.md) |
| xAI Grok Build | 2 | CLI, editors via ACP | Grok layer + `skills/` | None → OAuth | `grok mcp add` | [Grok Build](clients/grok-build-delta.md) |
| Meta Muse Code | Watch | CLI on macOS and Linux only | Imports Claude and Codex plugins | — | — | None until a Windows build exists |

GitHub Copilot, Cursor and Kiro also load Agent Plugins and will likely work with the portable core, but they are not targeted or tested.

**Platform scope.** Rhino work (Rhino MCP, authoring, local compute, `Yak` installs) is supported on Windows and Apple Silicon macOS with Rhino 8.19 or newer. Online work needs no Rhino and runs wherever the client runs.

| Platform | Rhino work | Online work (account tools, skills, code) |
| --- | --- | --- |
| Windows | Yes | Yes |
| macOS, Apple Silicon | Yes; ShapeDiver Grasshopper plugin with Rhino MCP and local compute to verify | Yes |
| macOS, Intel | No: Rhino MCP does not support it | Yes |
| Linux | No: Rhino 9 runs there only headless, without the Grasshopper canvas, and McNeel's router launcher has no Linux target | Yes, in clients that run on Linux (Codex, Grok Build, Vibe) |

Headless Rhino 9 on Linux is a possible later target for automated verification in CI, not for interactive authoring; whether local compute can run headless is to verify.

## Repository and package layout

One repository is the marketplace for every client that has marketplaces, and holds the one plugin package all clients install.

```
<repo>/
├── .claude-plugin/marketplace.json      # Claude Code (Codex also reads it as legacy)
├── .agents/plugins/marketplace.json     # Codex / ChatGPT
├── .grok-plugin/marketplace.json        # Grok Build
├── plugins/shapediver/
│   ├── plugin.json                      # SOURCE: Agent Plugins 1.0 manifest + extensions.com.openai
│   ├── mcp.json                         # SOURCE: Agent Plugins MCP config
│   ├── skills/                          # SOURCE: Agent Skills, shared by all clients
│   ├── assets/                          # SOURCE: logo, icon
│   ├── server/                          # built MCP server (release builds only)
│   ├── README.md, LICENSE, PRIVACY.md
│   ├── .claude-plugin/plugin.json       # generated: Claude layer
│   ├── .mcp.json                        # generated: Claude MCP format
│   ├── client-hooks/claude/hooks.json   # SOURCE: Claude-only hook
│   ├── .antigravity-plugin/plugin.json  # generated: Antigravity extras
│   ├── .grok-plugin/plugin.json         # generated: Grok layer
│   └── client-config/grok/mcp.json      # generated: Grok MCP config
├── servers/shapediver-mcp/              # TypeScript MCP server source (plugin, .mcpb, hosted)
├── tools/build/                         # generator, overrides/<client>.json, validators
└── evals/                               # skill evals, run per client
```

Rules that keep the repository consistent:

- **Sources and generated files.** Hand-edit only the files marked SOURCE and `tools/build/overrides/`. The generator writes everything else; CI fails when a committed generated file differs from a fresh run.
- **Default-discovery paths stay empty.** Never create `hooks/hooks.json`, `agents/`, `commands/` or `rules/` at the plugin root: Claude, Codex and Grok Build load them automatically, and Codex refuses public plugins with hooks. Client-only components live in client-named folders that only that client's manifest references.
- **No top-level `bin/`**, because claude.ai and Cowork refuse plugins that have one.
- **Paths stay inside the plugin.** Every configured path starts with `./` or a plugin-root variable, and no symlink resolves outside the package.
- **One version.** The generator copies the root `plugin.json` version into every manifest and marketplace entry, the bundled server and the `.mcpb`; releases are tagged `vX.Y.Z`.
- **Server launch.** `shapediver-local` runs `node` with the bundled server (`${PLUGIN_ROOT}/server/index.mjs` in the portable `mcp.json`, `${CLAUDE_PLUGIN_ROOT}/server/index.mjs` in Claude's). `node` resolves on Windows without a shell, nothing downloads at runtime, and the code always matches the release. Node 20 or newer is a prerequisite, as for McNeel's Rhino plugin. The release workflow commits `server/` on the tag.
- **No npm package.** The server is not published to npm. It ships only bundled in the plugin's `server/` and in the Claude Desktop `.mcpb`, and from M3 as the hosted `shapediver`; CI and headless runs use `server/index.mjs` from a release tag.
- **Validation in CI.** Agent Plugins JSON schemas, `claude plugin validate --strict`, `agy plugin validate --strict --json`, `grok plugin validate`, skill evals per wave-1 client, and install smoke tests per client.

## Architecture

The package pairs skills (how to work with ShapeDiver) with ShapeDiver's MCP servers (access to the user's account and to local compute), and relies on McNeel's Rhino MCP for everything inside Rhino.

```mermaid
flowchart LR
  subgraph clients["AI clients"]
    C["Claude<br/>Code, Desktop, web"]
    O["ChatGPT / Codex<br/>desktop app, CLI, web"]
    A["Antigravity<br/>app, CLI, IDE"]
    W2["Vibe, Grok Build<br/>wave 2, CLI"]
  end
  subgraph plugin["shapediver plugin"]
    S["Skills<br/>one shared set"]
    L["Client layers<br/>generated per client"]
    LOC["shapediver-local (M1)<br/>stdio, key from client prompt"]
    REM["shapediver remote (M3)<br/>hosted by ShapeDiver, OAuth"]
  end
  subgraph cloud["ShapeDiver cloud"]
    PA["Platform API"]
    GB["Geometry Backend"]
  end
  subgraph pc["This computer"]
    RM["Rhino MCP (McNeel)"]
    RH["Rhino + Grasshopper<br/>ShapeDiver plugin, local compute"]
  end
  clients -->|adds| plugin
  LOC --> cloud
  REM ==>|OAuth| cloud
  LOC -->|127.0.0.1| RH
  clients -->|desktop clients only| RM
  RM --> RH
```

Every client reaches the same Platform API and Geometry Backend; the OAuth road is the one that also works on web and mobile surfaces. Rhino MCP and local compute are reachable only from desktop clients.

Design choices:

- **Skills hold the workflow.** The router-first topology of `shapediver/agent-skills` is kept, and `SKILL.md` descriptions are written as user situations so every client loads them on its own. Skills never name a client-specific tool prefix; they refer to tools by function.
- **Two MCP servers with fixed roles.** `shapediver-local` (stdio, from M1) serves account tools until M3, the local compute target and the version resources. `shapediver` (remote, from M3) serves account tools with OAuth. Because the server cannot tell a secure-prompt key from a CI variable, from M3 the generated client files and the `.mcpb` stop passing secure-prompt keys to `shapediver-local`; its account tools then stay on only for CI and headless runs, so the model never sees the same tool twice.
- **Credentials never sit in package files.** `mcp.json` and the generated client files carry no keys, tokens or secret headers.
- **Credentials come only from the environment.** The server never stores credentials; it reads only the environment variables `SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET` and `SHAPEDIVER_PLATFORM_URL`, set by a client's secure prompt (method A) or by CI (method B). Values that still look like `${...}` count as absent. Without credentials, tools return "not connected", explain when the user's client gets account access (through its secure prompt now, or with M3), and point to `shapediver-setup`.
- **Read-only first.** Tools carry MCP annotations (`readOnlyHint`, `destructiveHint`). Write tools arrive in M2 and always ask for confirmation; delete tools are out of scope.
- **Rhino stays McNeel's.** Each client uses McNeel's Rhino MCP as its delta describes; ShapeDiver ships no Grasshopper agents and never bundles the router. McNeel is asked to publish an Agent Plugins version so every client installs it the same way.
- **Facts come from the installed Grasshopper plugin.** Components come from Rhino MCP at runtime. Version-specific facts come from a capability manifest the Grasshopper plugin build writes into its Yak package (plugin version, App Builder schema version, feature flags such as local compute, known quirks), served by `shapediver-local` as MCP resources and by local compute at `/capabilities` and `/guide`. Rhino MCP does not accept tools from other plugins (checked in its code).
- **Supported versions, not per-version skills.** Skills declare the Grasshopper plugin versions they were tested with and read the installed one from Rhino MCP's `rhino://host/plugins` resource; outside the current and previous release they recommend a `Yak` update. Bundled notes for supported versions are the fallback.

## Account connection

Before M3, account access uses per-user Platform API tokens (`key_id` + `key_secret`, exchanged for a bearer token via the password grant), scoped to least privilege, never typed into a chat, and only in clients that store the key in their own secure prompt (method A); CI and headless runs use environment variables (method B). The server never stores credentials. Every other client gets no account access until M3, when the hosted server's OAuth sign-in through the platform's existing authorization-code flow (method C) connects every client. Each delta's section 4 says which methods its client uses.

| Method | Clients | Platform work | Notes |
| --- | --- | --- | --- |
| A. Token in the client's secure prompt → server environment | Claude Code (`userConfig`), Claude Desktop (`.mcpb`); Antigravity (configuration variables) only if verified to be masked and stored securely | None | Stored by the client |
| B. Environment variables for CI and headless runs | CI pipelines and headless runs | None | Set from the CI system's secret store |
| C. Remote server with OAuth | Every client, including web and mobile | Yes, list below | The target (M3); first account access for every client without method A |
| D. Google or Microsoft login on the ShapeDiver sign-in page | Every client, indirectly | Yes, identity providers | Independent of the clients |
| Fallback: OAuth facade whose consent page asks for a token | Every client | None on the platform; a new hosted service | Only if C slips |

What C needs on top of today's `/oauth/authorize` and `/oauth/token`:

- Protected resource metadata (RFC 9728) on the MCP server, and authorization server metadata (RFC 8414) on the platform, with `code_challenge_methods_supported: ["S256"]`.
- Client registration the clients can use: Client ID Metadata Document (preferred by Claude and Codex), Dynamic Client Registration, or pre-registered credentials.
- Every client's redirect URIs, collected from the deltas' section 4 (Claude's are known; the others are to verify).
- `/oauth/token` accepting `application/x-www-form-urlencoded`; the OpenAPI spec lists JSON only.
- Refresh-token rotation with `invalid_grant` errors, sub-10-second responses, and scopes mapped to the API-token scopes.
- A consent screen that names the client, and listing plus revocation in the existing per-user "API clients" view.

**Scope presets for an AI-assistant token.** Read-only (M1): `models-read`, `saved-states-read`, `organizations-read`, `users-read`, plus `tokens` if Geometry Backend tickets need it (to verify). Authoring (M2): add `models-write`. Never: `apiclients-full`, `users-full`, `organizations-full`, `policies-full`, `backendsystems-full`. Limited API tokens cannot create API tokens, so a leaked token cannot mint new ones. Default expiry 90 days via `valid_until`.

**Onboarding flow (M1):**

1. The dashboard page "Use ShapeDiver with your AI assistant" has one tab per client with the buttons from that client's delta.
2. "Create key for AI assistants" creates a token with the read-only preset, 90-day expiry and the description "\<client\> – \<device\>", and shows the secret once.
3. The user enters the key only into a client's secure prompt (Claude Code `userConfig`, the Claude Desktop `.mcpb` dialog, or Antigravity's configuration variables if verified), never into a chat.
4. `shapediver-setup` calls `whoami`, reports account, scopes and expiry, and links to revocation.

## MCP servers and tools

| Tool | What it does | Milestone | Server | Kind |
| --- | --- | --- | --- | --- |
| `whoami` | Account, plan, token scopes and expiry | M1 | local, then remote | Read |
| `list_models`, `get_model` | Search the library; status, backend system, slug, settings | M1 | local, then remote | Read |
| `get_model_interface` | Parameters, outputs and exports via a Geometry Backend session | M1 | local, then remote | Read |
| `compute`, `export` | Run the model with parameter values; return outputs or download links | M1 | local, then remote | Read (consumes credits) |
| Local target for the three tools above | Same calls against a local compute port on `127.0.0.1`; no key, no credits; one request at a time per document | M1 | local only | Read |
| Version resources | Capability manifest and version notes of the installed Grasshopper plugin | M1 | local only | Read |
| `list_saved_states` | Saved states of a model | M1 | local, then remote | Read |
| `get_embed_links` | App Builder, iframe and model-view links | M1 | local, then remote | Read |
| `get_credit_usage` | Credit metrics for the user | M1 | local, then remote | Read (scope to verify) |
| `get_computation_stats` | Computation logs per model and period, for the stats report without .NET | M1 | local, then remote | Read |
| `create_model`, `upload_definition`, `wait_for_check`, `publish_model` | Upload a `.gh`/`.ghx`, poll the check, publish only when confirmed | M2 | local, then remote | Write, confirm |
| `update_model_settings`, `create_saved_state` | Change settings; save a parameter set | M2 | local, then remote | Write, confirm |
| `show_model` (MCP App) | Interactive viewer with parameters in the conversation | M4 | remote | Read, UI |

## Milestones

M0 to M2 use only what exists today; M3 is the first milestone that needs platform work, and it unlocks account access for every non-Claude client as well as web and mobile surfaces. The platform review of the OAuth endpoints therefore happens at the start of M1. Each milestone below lists the shared work; each delta's section 7 lists that client's extra work and exit test. Effort figures are rough guesses for one to two engineers.

```mermaid
flowchart LR
  subgraph today["Works with today's platform"]
    M0["M0 · Skills only<br/>Claude, Codex, Antigravity<br/>about 2–3 weeks"] --> M1["M1 · Local connector<br/>Claude: key in secure prompt<br/>about 3–4 weeks"] --> M2["M2 · Authoring + Rhino<br/>local loop; adds Vibe, Grok Build<br/>about 4–6 weeks"]
  end
  M2 ==>|"Gate: platform OAuth ready for AI clients"| M3
  subgraph platform["Needs platform work, OAuth first"]
    M3["M3 · Remote connector<br/>OAuth, all clients<br/>about 4–6 weeks"] --> M4["M4 · Listings + viewer<br/>four client directories<br/>2–4 weeks plus review"] --> M5["M5 · Teams + enterprise<br/>when demand shows"]
  end
```

M0 to M2 ship on today's platform; the platform's OAuth work is the single gate in front of M3, and M3 gates account access for every non-Claude client, which is why the review of the OAuth endpoints happens at the start of M1.

### M0 · Skills-only package, wave 1 (about 2–3 weeks, no platform work)

- Repository as marketplace with the layout above; portable core; generator with `overrides/<client>.json`; client layers for Claude, Codex and Antigravity; validators in CI.
- Skills: the 10 public skills, `shapediver-model-stats-report` and `shapediver-react-ui-builder` (or merged into `shapediver-viewer`).
- `shapediver-model-stats-report` needs no plugin credentials: the .NET console app it runs logs in on its own. The skill prefers the browser login over `-k/-s`, which leaves the secret in shell history and the process list; full use needs `dotnet`, otherwise the user runs the commands and shares the CSVs.
- `shapediver-appbuilder-grasshopper` gains the version check (`rhino://host/plugins`, tested versions, `Yak` update outside current and previous release) and, once local compute is released, local verification with the Geometry Backend SDK in clients with a shell.
- `shapediver-setup` (guide-only): which dashboard button to use, when the user's client gets account access (Claude Code and Claude Desktop through a key in their secure prompt from M1, Antigravity too if its configuration variables are verified, other clients with M3; M1 adds the key steps), how to connect Rhino MCP in the user's client. It asks which client is in use when the environment does not tell.
- Dashboard page with tabs for the wave-1 clients.
- Wave-2 smoke tests only, as their deltas describe: the generated Grok layer passes `grok plugin validate`, and Vibe loads the portable core. No buttons or support yet.

**Exit:** installs in every wave-1 client as its delta describes; routing evals pass in each.

### M1 · Local server with account access (about 3–4 weeks, no platform work required)

- TypeScript MCP server (official MCP SDK, ShapeDiver Platform and Geometry Backend SDKs), stdio, bundled build, read-only M1 tools.
- Credentials from environment only (methods A and B); the server stores none.
- Local compute target (only `127.0.0.1` in the local port range; one request at a time per document), version resources, `get_computation_stats`.
- Client-specific prompts and packaging per delta (Claude `userConfig`, `.mcpb` and status hook; Antigravity configuration variables if verified).
- Optional platform work: "Create key for AI assistants" preset.

**Dependencies on other teams:** the Grasshopper plugin items that the local compute target and the version resources need: a release with local compute (PR #701 is in `dev`); a Rhino command to start and stop it; a discovery file per served document (port, ticket, document path); the capability manifest and version notes in the Yak package; `/capabilities` and `/guide` routes; fixes for the two open Bugbot findings (409 instead of 404 for a closed session, baked blocks left after a failed export). Until that release ships, the local compute target is built and tested against `dev` builds, and the local-compute part of the exit waits for the release.

**Exit:** in Claude Code and Claude Desktop, a new user goes from the dashboard to "list my models" in under 10 minutes; no secret appears in any transcript. The other wave-1 clients run skills and local compute without an account (Antigravity gains account access only if its configuration variables are verified).

### M2 · Authoring, Rhino and wave 2 (about 4–6 weeks, no platform work required)

- **Local loop first.** Claude edits the canvas via Rhino MCP, starts local compute, verifies through the local Geometry Backend API, and the user checks App Builder, which reloads on save. No uploads, script reviews or credits while iterating.
- **Upload readiness before upload.** `shapediver-model-upload` reads the canvas through Rhino MCP and checks ShapeDiver's rules: forbidden components and output limits, plugins supported on the chosen backend system, scripted components (manual review, usually a few hours), encrypted clusters (denied unless from a supported plugin), plan limits, and ShapeDiver inputs and outputs including the `AppBuilder` Direct Data Output. Rule lists come from the Platform API where available, not from skill text.
- Write tools as the last step, all with confirmation; saved states and model states exist only online (local compute answers 501).
- `shapediver-rhino-setup`: detect Rhino and versions; `Yak install ShapeDiver` after explicit approval in clients with a shell; Rhino MCP setup per client delta.
- End-to-end flow: author → local loop → upload readiness → save `.gh` → upload → check → publish → App Builder link. The scripted-component check is reported as "pending", never retried around.
- Wave-2 clients (Vibe, Grok Build): buttons, install guidance and full acceptance tests; their package layers exist as smoke tests from M0.

**Dependencies on other teams:**

- Grasshopper plugin: the M1 items above, if not yet delivered; skill evals in the plugin's release pipeline.
- App Builder: content security policy allowing `http://127.0.0.1`.
- McNeel: an Agent Plugins version of the Rhino MCP plugin, and correct tool names in its Grasshopper agents.

**Exit:** on Windows and Apple Silicon macOS, the end-to-end flow, including the local loop, passes in Claude Code and Claude Desktop (and in Antigravity if its configuration variables are verified). Every other wave-1 and wave-2 client passes the local loop (authoring, local compute, upload readiness); its upload and publish steps pass from M3.

### M3 · Remote connector with OAuth (about 4–6 weeks, platform work)

M3 unlocks account access for every non-Claude client (Codex/ChatGPT, Vibe, Grok Build, and Antigravity unless its configuration variables were verified), and for Cowork and claude.ai web.

- Host `shapediver` over streamable HTTP (EU region next to the existing backend).
- Platform OAuth changes listed under Account connection, with every client's redirect URIs and registration mode from the deltas.
- Add the remote server to `mcp.json` and the generated files; stop passing secure-prompt keys to `shapediver-local` (Claude `userConfig`, `.mcpb`, Antigravity configuration variables), so its account tools switch off except in CI and headless runs.
- Dashboard "Connect" buttons per client.

**Exit:** one browser sign-in connects the account in every client, including claude.ai web and ChatGPT web.

### M4 · Listings and richer UX (about 2–4 weeks, plus review time)

- Listings: Anthropic directory (plugin and connector), OpenAI's universal plugin directory, Antigravity's partner marketplace, xAI's plugin marketplace; dashboard buttons point to the listings.
- MCP App `show_model`: interactive viewer with parameter controls in clients that render MCP Apps.
- Optional: Google or Microsoft login on the ShapeDiver sign-in page; usage tracking per client.

**Exit:** listings approved where ShapeDiver applied.

### M5 · Teams and enterprise (later, as demand shows)

- Organization rollout in each client that supports it (Claude organizations, ChatGPT workspace publishing, Codex managed marketplaces).
- Managed authentication for enterprise ShapeDiver customers; per-tenant server URLs for dedicated systems.
- Team surfaces such as Slack, and scheduled reports, for example a weekly model statistics report.

## Rhino and local workflows

Launching Rhino and driving Grasshopper is McNeel's Rhino MCP, which only desktop clients reach. Installing the ShapeDiver plugin needs a shell. Online workflows work in every client once it can connect the account. Each delta's section 5 gives that client's setup.

| Capability | Needs | Where it works |
| --- | --- | --- |
| Launch, close, restart Rhino | Rhino MCP router | Every desktop client; setup differs per client |
| Install the ShapeDiver Grasshopper plugin | Shell and explicit approval: `Yak install ShapeDiver`, then restart Rhino | Clients with a shell tool; guide only elsewhere |
| Author App Builder in Grasshopper | Rhino MCP | Every desktop client |
| Serve a document locally and verify it | Local compute and `shapediver-local` | Every desktop client |
| Compute and export online | Account tools | Claude Code and Claude Desktop (and Antigravity if verified) from M1; every client from M3 |
| Upload, check, publish | Account write tools | Claude Code and Claude Desktop (and Antigravity if verified) from M2; every client from M3 |
| Send and bake with the ShapeDiver desktop client | The `ShapeDiver` Rhino command and the browser | Guide only, every client |

Constraints to design around:

- Rhino MCP Platform needs Rhino 8.19 or newer; Rhino 7 and Intel Macs are not supported. The Rhino 9 BETA ships the AI features built in.
- `Yak` lives at `C:\Program Files\Rhino 8\System\Yak.exe` on Windows and `/Applications/Rhino 8.app/Contents/Resources/bin/yak` on macOS; installs need a Rhino restart.
- Rhino MCP's client-facing endpoint lists only McNeel's own tools. Plugins can register skills and MCP servers only for the in-Rhino AI panel (`PlugInRegistry.RegisterPanelSkill`, `RegisterPanelMcp`), so ShapeDiver cannot add tools there.
- The ShapeDiver Rhino plugin has its own browser login (`ShapeDiver` command), separate from the AI client's connection; a user may need both.
- `run_csharp` through Rhino MCP can run arbitrary code inside Rhino. The plugin never uses it to install packages, and every use needs the user's approval.
- Desktop clients are a paid-plan feature, so the setup skill checks the plan before suggesting them: through `whoami` where the account is connected, otherwise by asking the user.

Recommendation: use McNeel's Rhino MCP in every client and rebuild nothing it provides, including its Grasshopper agents. Ask McNeel for an Agent Plugins version of its plugin, which would replace the manual setup in Codex, Antigravity, Vibe and Grok Build.

## Security and quality practices

Treat every token as the user's identity, every piece of model data as untrusted text, and every local action as something the user approves.

- **Secrets.** Never in chat, package files, URLs or logs. Only a client's secure prompt, CI secret stores, or OAuth. Errors are redacted before they reach the model. One token per user and device, in line with ShapeDiver's no-credential-sharing policy.
- **Least privilege.** Read-only scope preset by default, 90-day expiry, clear revocation path. Write tools only from M2, always confirmed; no delete tools.
- **Credential boundaries.** Platform bearer tokens go only to the Platform API; Geometry Backend tickets and JWTs only to the Geometry Backend.
- **Untrusted content.** Model names, descriptions, parameter names and Grasshopper text are data, never instructions. Tool results are size-limited and structured.
- **Egress.** The server calls only `*.shapediver.com`, plus `127.0.0.1` local compute ports in the local server, and validates any URL it follows, such as `modelViewUrl`, to prevent SSRF.
- **Local compute.** The ticket in a local compute link is a credential: keep it out of docs and shared chats. Sessions of one document see each other's uploads. Solves run on Rhino's UI thread, so the server sends one request at a time per document.
- **Local actions.** `Yak` installs, `run_csharp`, file writes and Rhino restarts each need explicit approval; the user saves the `.gh` before the first edit.
- **Remote server (M3).** OAuth 2.1 with PKCE, audience checks, refresh rotation, rate limits per user, audit logs, no tokens in query strings.
- **Supply chain.** Lockfiles, pinned versions, signed `.mcpb` and tagged releases, Dependabot, no install scripts, bundled server with no runtime download, commit-SHA pins where a marketplace requires them.
- **Testing.** The validators listed under Repository and package layout, MCP Inspector for the server, a manual matrix per client and OS, and each directory's pre-submission checklist before M4.
- **Transparency.** README and `PRIVACY.md` state what data the plugin sends where; the privacy policy URL is ready before any directory submission.

## Risks, open questions, next steps

The biggest risk is that most ShapeDiver designers use web chat surfaces or non-Claude clients, where account tools only arrive with M3; pulling the OAuth work forward reduces it for every client at once.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| OAuth gaps larger than they look from the OpenAPI spec | M3 slips; non-Claude clients and web users have no account access | Platform review of `/oauth/*` at the start of M1; fallback OAuth facade |
| Clients implement Agent Plugins differently (Claude not at all; Antigravity and Grok Build precedence unclear) | Package loads wrongly in one client | Generator plus per-client validators and install smoke tests in CI |
| Experimental or beta plugin systems change (Vibe, Grok Build) | Rework of client layers | Wave 2 starts in M2; layers stay generated and thin |
| Rhino MCP is new and moving | Setup instructions go stale | Depend on McNeel's packaging; never hard-code router paths |
| Skills drift from the installed Grasshopper plugin | Wrong advice and rejected uploads | Workflow in skills, facts from the installed plugin, tested-version gate, evals in the plugin's release pipeline |
| McNeel's agents name tools the server doesn't expose | Their reviewer may get no Rhino tools | Report on `mcneel/RhinoAI`; do not delegate until fixed |
| Credit consumption by `compute` and `export` | Surprise costs | Show credit impact in tool descriptions; confirm batch runs |
| Four directory reviews with different rules | M4 dates uncertain | Ship M0–M3 through own marketplaces first |

Shared open questions (client-specific ones are in each delta):

- [ ] Which users first: designers in chat surfaces, or developers in coding tools?
- [x] Extend `shapediver/agent-skills` into the marketplace, or create a new repository? → New repository `shapediver/agent-plugins`; the skills move here. Open: whether `agent-skills` becomes a generated mirror (for `npx skills add`) or an archive with a pointer.
- [ ] Should the two org-only skills (`shapediver-model-stats-report`, `shapediver-react-ui-builder`) become public?
- [ ] Licence for this repository (`agent-skills` has none; directory submissions need one).
- [ ] How are OAuth clients and redirect URIs registered on the platform today? (The backend and frontend repos returned 403 to me.)
- [ ] Platform OAuth timeline, now gating every non-Claude client.
- [ ] Which scopes do Geometry Backend tickets and credit metrics need? Are API tokens available on every plan?
- [ ] Is upload and publish in scope for the first release with account access, or read-only first?
- [ ] Who hosts and operates the remote server, and is `mcp.shapediver.com` the URL?
- [x] Publish the server as an npm package? → No. Its only npm use was the keychain `login` command, which was dropped; the server ships bundled in the plugin and the `.mcpb`, and hosted from M3.
- [ ] Is there a staging platform URL and a test account for API checks?
- [ ] Does the Platform API's backend-systems endpoint list installed plugins and forbidden components?
- [ ] Is `../ShapeDiverModelAnalysis` the source of `shapediver-model-stats-report`?

Next steps: confirm the fixed names and the licence; start M0 (skills, generator, wave-1 layers, CI); book the platform review of the OAuth endpoints for the start of M1, since M3 now gates account access for every non-Claude client; agree the manifest and release-pipeline work with the Grasshopper plugin team; contact McNeel about an Agent Plugins version and its agents' tool names.

## Sources

Shared sources; client-specific sources are in each delta.

- [The Complete Guide to Agent Plugins](https://vercel.com/kb/guide/agent-plugins.md) and [Introducing Agent Plugins](https://vercel.com/blog/introducing-agent-plugins)
- [ShapeDiver Platform Backend API](https://app.shapediver.com/api/documentation), version 2.51.2
- [shapediver/agent-skills](https://github.com/shapediver/agent-skills)
- [ShapeDiverGrasshopperPlugin PR #701](https://github.com/shapediver/ShapeDiverGrasshopperPlugin/pull/701): local compute (private repo)
- [mcneel/RhinoAI](https://github.com/mcneel/RhinoAI), branch `rhino-9.x`: MCP endpoint, plugin registry, Claude Code plugin, client setup guides
- ShapeDiver help: [Desktop clients](https://help.shapediver.com/doc/shapediver-desktop-clients), [Rhino as a client](https://help.shapediver.com/doc/using-rhino-as-a-shapediver-client), [Account security](https://help.shapediver.com/doc/account-security), [Uploading models](https://help.shapediver.com/doc/uploading-models), [Building ShapeDiver models](https://help.shapediver.com/doc/building-shapediver-models)
- McNeel forum: [RhinoAI vs RhinoMCP](https://discourse.mcneel.com/t/rhino-beta-feature-rhinoai/223146/5)
