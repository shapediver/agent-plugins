# ShapeDiver Agent Plugin — Main Plan v0.2

Snapshot of 2026-11-26. From now on this file is the source of truth; change it through pull requests.

## Summary

Ship one plugin package, `shapediver`, from one repository to five AI clients: Claude, OpenAI Codex and ChatGPT, Google Antigravity, Mistral Vibe and xAI Grok Build. The package has a portable core in the Agent Plugins 1.0 format that Codex, Antigravity and Vibe load natively, plus thin generated layers for clients that need their own manifest. Milestones M0 to M2 need no platform changes; M3 (remote connector with OAuth) is the first platform milestone and the only way to give every client the same account connection.

**Main goal: full local development loops with agents** (product owner, 2026-12-02). An agent edits a Grasshopper definition through Rhino MCP, serves it with the Grasshopper plugin's local compute, opens the resulting App Builder app in its own browser, and tests it the way a user would: it sets parameters, interacts in the 3D scene, changes themes and settings live, and reads what the page shows and logs. Then it edits again. The same loop covers code the agent writes against a locally served model: Viewer apps, App Builder forks, embeds and themes. No upload, credits or key is needed while iterating. Account access and the online tools serve this loop and the work around it (upload, publish, analysis). The loop is the core of M2 (see [Local development loop](#local-development-loop)).

What the research found:

- **One format, mostly.** Agent Plugins 1.0 (steering committee: Amazon, Cursor, Microsoft, OpenAI, Vercel; Google joined in August 2026) standardizes `skills/` and `mcp.json`. Codex, Antigravity and Vibe load it; Claude Code keeps its own `.claude-plugin` format, and Grok Build uses a Claude-like layout.
- **Accounts are the hard part.** The standard has no credential fields, and every client handles API keys differently or not at all. Before M3, account access exists only where the client stores a key in its own secure prompt: Claude Code and Claude Desktop, plus Antigravity if its configuration variables are verified to be masked and stored securely. Codex/ChatGPT, Vibe, Grok Build, Cowork and claude.ai web get no account access until M3 gives every client the same browser sign-in to the hosted server; until then skills, Rhino authoring and local compute still work for them, since those need no account. The ShapeDiver server never stores credentials.
- **The platform is closer to OAuth than assumed.** `/oauth/authorize` and `/oauth/token` already support authorization code + PKCE (S256) and refresh tokens for the Rhino and desktop clients. Clients need discovery metadata, client registration, their redirect URIs and form-encoded token requests on top.
- **Rhino is McNeel's.** Rhino MCP starts Rhino and drives Grasshopper; McNeel's Claude Code plugin is a dependency there, other clients configure it by hand until McNeel publishes an Agent Plugins version.
- **Local compute changes authoring.** The Grasshopper plugin's local compute ([PR #701](https://github.com/shapediver/ShapeDiverGrasshopperPlugin/pull/701), merged into `dev`) serves an open document through the Geometry Backend API on `127.0.0.1`, so authoring can loop locally without uploads, credits or a key.
- **Most content exists.** The ten skills in `shapediver/agent-skills` become the base of the shared skill set. They cover writing code against ShapeDiver well, but no skill covers analytics. The know-how of an internal stats skill and an internal analysis toolkit fills that gap through a new skill and new server tools.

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
│   ├── .mcp.json                        # generated: Claude Code and Grok Build MCP config, no keys
│   ├── mcp_config.json                  # generated: Antigravity MCP config
│   ├── client-hooks/claude/             # SOURCE: Claude-only hook (hooks.json, status.mjs)
│   ├── .antigravity-plugin/plugin.json  # generated: Antigravity extras
│   └── .grok-plugin/plugin.json         # generated: Grok metadata (not read while the root plugin.json exists)
├── packaging/mcpb/manifest.json         # generated: Claude Desktop .mcpb manifest (packed by tools/build/src/mcpb.ts)
├── servers/shapediver-mcp/              # TypeScript MCP server source (plugin, .mcpb, hosted)
├── tools/build/                         # generator, overrides/<client>.json, validators
├── tools/examples/                      # compiles the skills' TypeScript examples against pinned SDKs
└── evals/                               # skill evals, run per client
```

Rules that keep the repository consistent:

- **Sources and generated files.** Hand-edit only the files marked SOURCE and `tools/build/overrides/`. The generator writes everything else; CI fails when a committed generated file differs from a fresh run.
- **Default-discovery paths stay empty.** Never create `hooks/hooks.json`, `agents/`, `commands/` or `rules/` at the plugin root: Claude, Codex and Grok Build load them automatically, and Codex refuses public plugins with hooks. Client-only components live in client-named folders that only that client's manifest references.
- **No top-level `bin/`**, because claude.ai and Cowork refuse plugins that have one.
- **Paths stay inside the plugin.** Every configured path starts with `./` or a plugin-root variable, and no symlink resolves outside the package.
- **One version.** The generator copies the root `plugin.json` version into every manifest and every marketplace entry whose format has a version field, the bundled server and the `.mcpb`; releases are tagged `vX.Y.Z`. Codex's marketplace entry has no version field; Codex reads the version from the plugin.
- **Server launch.** `shapediver-local` runs `node` with the bundled server (`${PLUGIN_ROOT}/server/index.mjs` in the portable `mcp.json` and Antigravity's `mcp_config.json`, `${CLAUDE_PLUGIN_ROOT}/server/index.mjs` in `.mcp.json` and the Claude manifest). Which client reads which file, checked 2026-11-28: Codex and Vibe `mcp.json`; Antigravity `mcp_config.json`; Grok Build `.mcp.json`; Claude Code the inline `mcpServers` of `.claude-plugin/plugin.json`, which carries the key settings and wins over `.mcp.json` ([M1 plan](m1-implementation.md), WP1). `node` resolves on Windows without a shell, nothing downloads at runtime, and the code always matches the release. Node 20 or newer is a prerequisite, as for McNeel's Rhino plugin. The release workflow commits `server/` on the tag.
- **No npm package.** The server is not published to npm. It ships only bundled in the plugin's `server/` and in the Claude Desktop `.mcpb`, and from M3 as the hosted `shapediver`; CI and headless runs use `server/index.mjs` from a release tag.
- **Validation in CI.** Agent Plugins JSON schemas, `claude plugin validate --strict`, `agy plugin validate --strict --json`, `grok plugin validate`, and install smoke tests per client. Skill evals per wave-1 client run locally on a developer machine for now; moving them into CI needs model keys in GitHub's secret store and is decided later.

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
    BR["Browser (M2)<br/>client's own tool or a browser MCP<br/>App Builder, Viewer apps"]
  end
  clients -->|adds| plugin
  LOC --> cloud
  REM ==>|OAuth| cloud
  LOC -->|127.0.0.1| RH
  clients -->|desktop clients only| RM
  RM --> RH
  clients -->|desktop clients only| BR
  BR -->|127.0.0.1| RH
```

Every client reaches the same Platform API and Geometry Backend; the OAuth road is the one that also works on web and mobile surfaces. Rhino MCP, local compute and the agent's browser are reachable only from desktop clients.

Design choices:

- **Skills hold the workflow, tools hold the access.** The router of `shapediver/agent-skills` is kept as the entry for account requests and unclear ones, and `SKILL.md` descriptions are written as user situations so every client loads them on its own; a clear request may open its skill directly. Skills never name a client-specific tool prefix; they refer to tools by function. How a request finds its skill and tools is fixed under [Skills and routing](#skills-and-routing).
- **Two MCP servers with fixed roles.** `shapediver-local` (stdio, from M1) serves account tools until M3, the local compute target and the version resources. `shapediver` (remote, from M3) serves account tools with OAuth and is the default sign-in in every client from then on. From M3, a key in `shapediver-local` is a fallback, not a second default (decided 2026-12-01): the secure-prompt key fields stay, optional and empty where the client allows it, and `shapediver-setup` offers them only for CI and headless runs, local file work the hosted server cannot reach (see M3), dedicated systems the hosted server does not serve (M5), and users who cannot add a remote connector. The server cannot tell a secure-prompt key from a CI variable, so how the model is kept from seeing the same account tool twice when a user sets a key and signs in is decided in the M3 plan.
- **Credentials never sit in package files.** `mcp.json` and the generated client files carry no keys, tokens or secret headers.
- **Credentials come only from the environment.** The server never stores credentials; it reads only the environment variables `SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET` and `SHAPEDIVER_PLATFORM_URL`, set by a client's secure prompt (method A) or by CI (method B). Values that still look like `${...}` count as absent. Without credentials, tools return "not connected", explain when the user's client gets account access (through its secure prompt now, or with M3), and point to `shapediver-setup`.
- **Read-only first.** Tools carry MCP annotations (`readOnlyHint`, `destructiveHint`). Write tools arrive in M2 and always ask for confirmation; delete tools are out of scope.
- **Rhino stays McNeel's.** Each client uses McNeel's Rhino MCP as its delta describes; ShapeDiver ships no Grasshopper agents and never bundles the router. McNeel is asked to publish an Agent Plugins version so every client installs it the same way.
- **The browser stays the client's** (2026-12-02). The agent opens and operates apps with its client's own browser tool, or, where the client has none, with a browser MCP server the user adds; each delta's section 5 says which. ShapeDiver ships no browser automation and bundles no browser. What ShapeDiver adds is what a browser tool cannot know: which documents are served locally and the link that opens each one (`shapediver-local`), how to work an App Builder app (skills), and pages that are easy to test (App Builder and Viewer hooks, M2 dependencies).
- **Local compute behaves like the Geometry Backend.** Agents test against it as if it were the online backend, so every difference is a wrong conclusion waiting to happen. Local compute answers supported calls exactly as the Geometry Backend does, `501` for the rest, and adds local-only routes only under `/api/v2/local/`.
- **Facts come from the installed Grasshopper plugin.** Components come from Rhino MCP at runtime. Version-specific facts come from a capability manifest the Grasshopper plugin build writes into its Yak package (plugin version, App Builder schema version, feature flags such as local compute, known quirks), served by `shapediver-local` as MCP resources and by local compute at `/api/v2/local/info` and `/api/v2/local/guide` (names proposed to the plugin team, 2026-12-02). Rhino MCP does not accept tools from other plugins (checked in its code).
- **Supported versions, not per-version skills.** Skills declare the Grasshopper plugin versions they were tested with and read the installed one with the read-only library script `read.cs` (Rhino MCP in Rhino 9.1 serves no `rhino://host/plugins` resource); if it cannot run, they ask the user. Older than the previous release, they recommend a `Yak` update. A newer version is fine: skills never block it or suggest a downgrade, and they trust the components' actual inputs, read at runtime, over their own notes. Bundled notes for supported versions are the fallback.

## Skills and routing

`shapediver-router` is the entry for account requests (the assistant should do something now with the user's account or models) and for requests whose kind or area is unclear. It decides what kind of help the user wants, then hands over to exactly one skill. The deciding question is: should the assistant do it now, or produce something the user will run themselves? A request that clearly fits one skill's description may open that skill directly: every description names its neighbours, and every skill starts with the checks that must hold without the router (account requests go to the router; no keys in the chat).

Decided on 2026-11-27, after the first full routing runs: Claude (Sonnet and Opus) skipped the router for about 40% of clear requests and still opened the right skill (247 of 262 cases on Sonnet), even though every skill told it to stop and read the router first. Enforcing the order would need a hook (not allowed in this package), a client-specific setting, or a single entry skill. Codex opened the router first in almost every case; both orders are correct.

Three exceptions keep this unambiguous. Setup requests (install, connect, check) may open `shapediver-setup` directly, because clients such as Codex open it as the onboarding skill. `shapediver-appbuilder` is a routing-only step inside the App Builder family: it may sit before one `shapediver-appbuilder-*` skill and does no work itself. `shapediver-platform-geometry-workflows` combines both APIs and may read `shapediver-platform-backend` and `shapediver-geometry-backend` after it for their code. The routing evals check exactly this: the expected skill loads and no ShapeDiver skill outside its route loads; the router may load first, and is required only where it is the expected skill.

| The user wants | Kind | Goes to | Reaches ShapeDiver through |
| --- | --- | --- | --- |
| To install or connect the plugin, the account or Rhino, or to check that connection | Setup | `shapediver-setup`, `shapediver-rhino-setup` | `whoami`, the shell, Rhino MCP |
| The assistant to do something now with their own account, models or open Grasshopper document: look up, analyse, compute, author, upload | Act | The act skill for that task | MCP tools and Rhino MCP |
| Software or configuration they will run themselves: a web app, viewer code, an App Builder setup, a backend integration, a script | Build | The build skill for that area | The code the assistant writes; the skill teaches the API |

Rules that keep this unambiguous:

- **One skill per request.** Apart from the exceptions above, one skill handles a request. A request with parts of two kinds ("analyse my model, then write a dashboard for it") is handled in order, one skill per part.
- **Act skills use tools.** They never write code to reach the account and never ask for keys. Without account access they say when the user's client gets it, with the same message as the tools. If the user then wants code to run with their own key, that is a build request.
- **Build skills write code.** They never act on the account for the user. Generated code reads the `SHAPEDIVER_*` environment variables and never contains keys. When the account is connected they may use the read-only lookup tools (`whoami`, `list_models`, `get_model`) to fill in identifiers; otherwise they ask for non-secret identifiers such as a slug or model view URL.
- **Descriptions name the neighbour.** Each skill description says when to use it and which skill takes the other kind of request, for example "Do NOT use this skill for writing code that reads computation logs; use `shapediver-geometry-backend`". Each tool description names the act skill that explains its results. Routing evals include pairs of act and build requests on the same topic.
- **One home per fact.** API facts (endpoints, fields, units, limits, known quirks) live once, in a reference file of the build skill for that API. Act skills link to those files instead of copying them, and keep only workflow and interpretation. Tool results use the API's field names. Links between skills are relative paths inside `skills/`, since all skills ship together.

| Skill | Kind | Covers | Milestone | Source |
| --- | --- | --- | --- | --- |
| `shapediver-router` | Entry | Picks the kind and the skill; gathers identifiers | M0 | `agent-skills`, revised |
| `shapediver-setup` | Setup | Install, account access per client, Rhino MCP connection | M0; key steps in M1 | New |
| `shapediver-rhino-setup` | Setup | Rhino and plugin versions, `Yak` install, Rhino MCP | M2 | New |
| `shapediver-models` | Act | Find, inspect, compute and export the user's own models; saved states and embed links | M1 | New |
| `shapediver-model-insights` | Act | Performance, failures, usage and credits of the user's own models and account; written report | M1 | New, from the know-how of the internal stats skill and analysis toolkit |
| `shapediver-model-upload` | Act | Upload readiness, upload, check, publish | M2 | New |
| `shapediver-appbuilder-grasshopper` | Act | App Builder authoring in the open Grasshopper document, local verification | M0; local loop in M2 | `agent-skills` |
| `shapediver-app-check` (name proposed) | Act | Opens an app in the agent's browser, against local compute or an online model, works it as a user would (parameters, 3D interactions, exports, live theme and settings changes), and reports what it saw | M2 | New |
| `shapediver-appbuilder`, `-fork`, `-iframe`, `-theme` | Build | App Builder apps; `shapediver-appbuilder` picks one of the four, including `-grasshopper` | M0; local loop in M2 | `agent-skills` |
| `shapediver-viewer` | Build | Viewer V3 code, CDN and NPM, React | M0; local loop in M2 | `agent-skills` |
| `shapediver-platform-backend` | Build | Code against the Platform API | M0; coverage extended in M1–M2 | `agent-skills` |
| `shapediver-geometry-backend` | Build | Code against the Geometry Backend API | M0; coverage extended in M1–M2 | `agent-skills` |
| `shapediver-platform-geometry-workflows` | Build | Code that spans both APIs | M0; coverage extended in M1–M2 | `agent-skills` |

**Coverage.** Build skills cover every user-facing area of both APIs:

- **Platform API:** authentication, models (create, settings, slug, embedding and domains), saved states and their sharing, model sharing and transfers, tags and bookmarks, users and organisations (members, invitations), API tokens and clients, Geometry Backend tokens, credit metrics, notifications, and webhook triggers.
- **Geometry Backend:** sessions, outputs, exports, files, sdTF, model states, assets and downloads, textures, glTF and AR, model configuration and definitions, and analytics (computation log, session analytics, credit metrics).

They leave out payments, user and organisation secrets, platform administration, and endpoints that only ShapeDiver's own systems may call. Tools cover reads from M1 and confirmed writes from M2; never deletes, payments or secrets. Tools act only with the user's own token, so they see the user's own models and account and those of their organisations, never other customers' data. Analytics comes first (M1, with `shapediver-model-insights`); the remaining gaps follow in M2, ordered by user value.

## Account connection

Before M3, account access uses per-user Platform API tokens (`key_id` + `key_secret`, exchanged for a bearer token via the password grant), scoped to least privilege, never typed into a chat, and only in clients that store the key in their own secure prompt (method A); CI and headless runs use environment variables (method B). The server never stores credentials. Every other client gets no account access until M3, when the hosted server's OAuth sign-in through the platform's existing authorization-code flow (method C) connects every client. Each delta's section 4 says which methods its client uses.

| Method | Clients | Platform work | Notes |
| --- | --- | --- | --- |
| A. Token in the client's secure prompt → server environment | Claude Code (`userConfig`), Claude Desktop (`.mcpb`); Antigravity (configuration variables) only if verified to be masked and stored securely | None | Stored by the client |
| B. Environment variables for CI and headless runs | CI pipelines and headless runs | None | Set from the CI system's secret store |
| C. Remote server with OAuth | Every client, including web and mobile | Yes, list below | The target (M3); first account access for every client without method A |
| D. Google or Microsoft login on the ShapeDiver sign-in page | Every client, indirectly | Yes, identity providers | Independent of the clients |
| Fallback: OAuth facade whose consent page asks for a token | Every client | None on the platform; a new hosted service | Only if C slips |

**Platform epic for C.** [SS-10639](https://shapediver.atlassian.net/browse/SS-10639) builds method C on the platform: 15 backend and 7 frontend tasks, about 45 + 20 engineer-days, re-sized by its spike BE-1, which also answers how OAuth clients are registered today. Its task plan letters the options differently: its "option D" is method C here, its "option C" is the fallback facade, and its "option E" is method D. It leaves out hosting the remote server, which needs its own epic and owner. Reviewed against this plan on 2026-12-01: the epic covers every item below, but it is written for Claude only; the items marked *(add to SS-10639)* are what it still needs for M3's exit in every client.

What C needs on top of today's `/oauth/authorize` and `/oauth/token`:

- Protected resource metadata (RFC 9728) on the MCP server, and authorization server metadata (RFC 8414) on the platform, with `code_challenge_methods_supported: ["S256"]`.
- The `resource` parameter (RFC 8707) and tokens bound to the MCP server as audience, so the server can check it.
- Client registration the clients can use: Client ID Metadata Document as the main path, because it serves every client without a registration per client and Claude and Codex prefer it; a pre-registered client for testing; Dynamic Client Registration only for a client that needs it. The consent screen's verified client domains cover every client, not only claude.ai *(add to SS-10639)*.
- Every client's redirect URIs, collected from the deltas' section 4 (Claude's are known; the others are to verify). Loopback redirects on any port, with the path from the client's own registration rather than a fixed `/callback` *(add to SS-10639, which lists Claude's only)*.
- `/oauth/token` accepting `application/x-www-form-urlencoded`; the OpenAPI spec lists JSON only.
- Refresh-token rotation with `invalid_grant` errors and sub-10-second responses.
- Scopes mapped to the API-token scopes, covering the whole read-only preset below: `tokens` (without it no Geometry Backend token, so no interface, compute, export or analysis), `notifications-read` and the two credit-metric scopes; a request without `scope` gets exactly that preset *(add to SS-10639, which lists four scopes)*.
- The hosted server reaches the Platform API through a token exchange, not by passing the client's token on (the MCP specification forbids token passthrough) *(open in SS-10639; to settle in BE-1)*.
- A consent screen that names the client, and listing plus revocation in the existing per-user "API clients" view.
- Done when a non-Claude client (ChatGPT or Codex) signs in on staging as well as claude.ai *(add to SS-10639)*.

**Scope presets for an AI-assistant token.** Read-only (M1): `models-read`, `saved-states-read`, `organizations-read`, `users-read`, `notifications-read`, `user-model-sessions-read` and `organization-model-sessions-read` (credit metrics), plus `tokens` for Geometry Backend tokens, including the `group.analytics` token the analysis tools need. Which scopes and plans let an ordinary key get a `group.analytics` token is to verify. Authoring (M2): add `models-write`. Never: `apiclients-full`, `users-full`, `organizations-full`, `policies-full`, `backendsystems-full`. Limited API tokens cannot create API tokens, so a leaked token cannot mint new ones. Default expiry 90 days via `valid_until`.

**Onboarding flow (M1):**

1. The dashboard page "Use ShapeDiver with your AI assistant" has one tab per client with the buttons from that client's delta.
2. "Create key for AI assistants" creates a token with the read-only preset, 90-day expiry and the description "\<client\> – \<device\>", and shows the secret once.
3. The user enters the key only into a client's secure prompt (Claude Code `userConfig`, the Claude Desktop `.mcpb` dialog, or Antigravity's configuration variables if verified), never into a chat.
4. `shapediver-setup` calls `whoami`, reports account, scopes and expiry, and links to revocation.

## MCP servers and tools

| Tool | What it does | Milestone | Server | Kind |
| --- | --- | --- | --- | --- |
| `whoami` | Account, plan, token scopes and expiry | M1 | local, then remote | Read |
| `list_models`, `get_model` | Search the library; status, backend system, slug, settings, check result with its reasons, usage statistics, compute limits | M1 | local, then remote | Read |
| `get_model_interface` | Parameters, outputs and exports via a Geometry Backend session | M1 | local, then remote | Read |
| `compute`, `export` | Run the model with parameter values; return outputs or download links | M1 | local, then remote | Read (consumes credits) |
| Local target for the three tools above | Same calls against a local compute port on `127.0.0.1`; no key, no credits; one request at a time per document; Grasshopper messages of the solve | M2 (moved from M1, 2026-12-02) | local only | Read |
| Version resources | Capability manifest and version notes of the installed Grasshopper plugin | M2 (moved from M1) | local only | Read |
| `list_local_documents` | Documents served by local compute on this computer: name, path, port, plugin version, from the plugin's discovery files | M2 | local only | Read |
| `get_local_app_link` | The App Builder link for a served document, optionally with an App Builder version or a fork's local address, for the agent's browser | M2 | local only | Read |
| `list_saved_states` | Saved states of a model | M1 | local, then remote | Read |
| `get_embed_links` | App Builder, iframe and model-view links | M1 | local, then remote | Read |
| `get_credit_usage` | Credit usage of the user or an organisation by hour, day or month, and per model | M1 | local, then remote | Read (per-model token rights to verify) |
| `get_computation_stats` | Computation log of one or more models for a period, filtered by type (computation, export, load) and status; returns summaries: percentiles per phase, slowest components, failures by reason, waits explained by model loads, counts per day and hour | M1 | local, then remote | Read |
| `export_computation_log` | Writes the raw computation records of a period to a local file for deeper analysis (logs can be hundreds of MB) | M1 | local only | Read; writes a file after approval |
| `get_session_analytics` | Sessions of a model for a period: counts, billable and interaction counts, duration, origins and referrers (no IP addresses) | M1 | local, then remote | Read |
| `list_notifications` | Recent notifications: failed computations and exports, credit-limit warnings, model check results | M1 | local, then remote | Read |
| `create_model`, `upload_definition`, `wait_for_check`, `publish_model` | Upload a `.gh`/`.ghx`, poll the check, publish only when confirmed | M2 | local, then remote | Write, confirm |
| `update_model_settings`, `create_saved_state` | Change settings; save a parameter set | M2 | local, then remote | Write, confirm |
| `show_model` (MCP App) | Interactive viewer with parameters in the conversation | M4 | remote | Read, UI |

The analysis tools reach the Geometry Backend with a short-lived `group.analytics` token from the Platform (one request can cover several models), page through results automatically, retry a failed page with a smaller page size, and call only an allowlist of read endpoints.

## Milestones

M0 to M2 use only what exists today; M3 is the first milestone that needs platform work, and it unlocks account access for every non-Claude client as well as web and mobile surfaces. The platform review of the OAuth endpoints therefore happens at the start of M1. Each milestone below lists the shared work; each delta's section 7 lists that client's extra work and exit test. Effort figures are rough guesses for one to two engineers.

```mermaid
flowchart LR
  subgraph today["Works with today's platform"]
    M0["M0 · Skills only<br/>Claude, Codex, Antigravity<br/>about 2–3 weeks"] --> M1["M1 · Local connector<br/>Claude: key in secure prompt<br/>about 3–4 weeks"] --> M2["M2 · Local development loop<br/>Rhino, local compute, browser;<br/>upload; adds Vibe, Grok Build<br/>about 6–8 weeks"]
  end
  M2 ==>|"Gate: platform OAuth ready for AI clients"| M3
  subgraph platform["Needs platform work, OAuth first"]
    M3["M3 · Remote connector<br/>OAuth, all clients<br/>about 4–6 weeks"] --> M4["M4 · Listings + viewer<br/>four client directories<br/>2–4 weeks plus review"] --> M5["M5 · Teams + enterprise<br/>when demand shows"]
  end
```

M0 to M2 ship on today's platform; the platform's OAuth work is the single gate in front of M3, and M3 gates account access for every non-Claude client, which is why the review of the OAuth endpoints happens at the start of M1.

### M0 · Skills-only package, wave 1 (about 2–3 weeks, no platform work)

- Repository as marketplace with the layout above; portable core; generator with `overrides/<client>.json`; client layers for Claude, Codex and Antigravity; validators in CI.
- Skills: the ten skills from `shapediver/agent-skills`, plus `shapediver-setup`. The internal `shapediver-react-ui-builder` is dropped; `shapediver-viewer` covers it.
- Every migrated skill is reviewed against this plan before it ships:
  - its kind and description follow [Skills and routing](#skills-and-routing);
  - no keys in chat or on command lines, no scripts that install packages, tools named by function;
  - frontmatter `name`, `description` and `license`; what a skill needs lives in its own folder (`references/`);
  - facts in one home.
- Known issues from the first read of `agent-skills`, fixed in that review:
  - The router asks for the access key ID and secret and passes them to `scripts/get-model-info.js`, which runs `npm install` on first use and hard-codes an OAuth client ID. The script is dropped: the router looks up identifiers with the read-only tools when connected, otherwise it asks for non-secret identifiers.
  - `shapediver-viewer` describes that helper differently from its code.
  - One Viewer reference calls a model state a saved state; the Platform skill keeps them apart.
  - The README's structure tree is out of date.
  - Token scopes appear as `group.view` in REST examples and as an SDK enum elsewhere; the review checks both forms.
- The eval cases of `agent-skills` move to `evals/`, outside the plugin, and run in the real clients: routing cases per client, task-quality cases through `claude plugin eval` with a judge. Its API-based eval scripts are not kept. Routing evals add pairs of act and build requests.
- `shapediver-appbuilder-grasshopper` gains the version check (`read.cs`, tested versions, `Yak` update for versions older than the previous release, newer versions used as discovered) and, once local compute is released, local verification with the Geometry Backend SDK in clients with a shell.
- `shapediver-setup` (guide-only): which dashboard button to use, when the user's client gets account access (Claude Code and Claude Desktop through a key in their secure prompt from M1, Antigravity too if its configuration variables are verified, other clients with M3; M1 adds the key steps), how to connect Rhino MCP in the user's client. It asks which client is in use when the environment does not tell.
- Dashboard page with tabs for the wave-1 clients.
- Wave-2 smoke tests only, as their deltas describe: the generated Grok layer passes `grok plugin validate`, and Vibe loads the portable core. No buttons or support yet.

**Exit:** installs in every wave-1 client as its delta describes; routing evals pass in each.

Work packages and pull-request order: [M0 implementation plan](m0-implementation.md).

### M1 · Local server with account access (about 3–4 weeks, no platform work required)

- TypeScript MCP server (official MCP SDK; one small typed fetch client for both ShapeDiver APIs, because the ShapeDiver SDKs call the global `fetch` and cannot be routed through the egress guard), stdio, bundled build, read-only M1 tools. Compute and export use short-lived `group.view` and `group.export` tokens; analysis uses `group.analytics`.
- Credentials from environment only (methods A and B); the server stores none.
- Local compute target and version resources: moved to M2 (decided 2026-12-02, [M1 plan](m1-implementation.md) D21). The plugin's local compute (SS-10371) has no discovery file and no capability manifest, so the server cannot find a served document or its ticket, and both belong to the local loop, which is M2's core. The M1 code for them stays, built against an assumed format and off in every install.
- The act skill `shapediver-models` for the lookup, compute and export tools, with the credit impact of each compute or export.
- Analysis tools (`get_computation_stats`, `export_computation_log`, `get_session_analytics`, `get_credit_usage`, `list_notifications`) and the act skill `shapediver-model-insights`. The skill takes over the know-how of the internal stats skill:
  - how model loading and queueing work, waits for a load versus waits for a free worker;
  - the cold first computation after a load, instancing and worker pressure;
  - known logging bugs and the report structure.

  It also takes the API notes of the internal analysis toolkit, such as date filters that fail and unfiltered queries that time out. The skill no longer uses the .NET console app: the server computes the summaries the skill's script used to compute.
- Analytics references in `shapediver-geometry-backend` and `shapediver-platform-backend` (computation log, session analytics, credit metrics, `group.analytics` tokens). They are the one home for the field meanings and quirks that `shapediver-model-insights` links to.
- To verify with a non-admin key at the start of M1: which scopes and plans allow a `group.analytics` token; whether `strict_limit=true` returns full pages of 100 log records; how long the computation log is kept (about two months observed).
- Client-specific prompts and packaging per delta (Claude `userConfig`, `.mcpb` and status hook; Antigravity configuration variables if verified).
- No platform work needed for sign-in: the access-key password grant on `/oauth/token` exists today (SS-3734) and needs only a public Platform API client id that allows access keys, has no origin limit and requires no feature. The server uses the existing "Generic application" client; a dedicated client can replace it later ([M1 plan](m1-implementation.md), D7). OAuth (SS-10639) stays M3. Optional: the "Create key for AI assistants" preset.
- Release workflow: builds `server/index.mjs`, commits it on the `vX.Y.Z` tag, packs the `.mcpb` and publishes it with SHA-256 sums and a GitHub build attestation. No certificate signature in M1 (decided 2026-12-02, [M1 plan](m1-implementation.md) D11): no Claude Desktop version can recognise one yet, and the `mcpb` CLI's signed bundles do not install.

**Dependencies on other teams:** none for M1 itself. The Grasshopper plugin items for local compute moved to M2's dependencies with the local target.

**Exit:** in Claude Code and Claude Desktop, a new user goes from the dashboard to "list my models" in under 10 minutes, and gets a performance report on one of their own models from `shapediver-model-insights`; no secret appears in any transcript. The other wave-1 clients run skills without an account, and their account tools load and answer "not connected" with the client timing (Antigravity: decided 2026-11-28, no account access before M3).

### M2 · Local development loop, Rhino and wave 2 (about 6–8 weeks, no platform work required)

The main goal of the project lands here: the full local development loop with the agent testing in its own browser ([Local development loop](#local-development-loop) has the shape). Order inside M2: browser facts per client, then the loop, then upload, then wave 2.

- **Browser facts first.** Per client and OS, before any skill text: which browser tool the agent has, whether it opens the deployed App Builder against `127.0.0.1`, what happens at the browser's local-network access prompt and whether the user's one-time grant persists, whether it can run JavaScript in the page (live theme changes), read the console and network log, take screenshots of the WebGL canvas, and click or drag at coordinates inside it. Results go into each delta's section 5; the M2 plan picks the browser MCP server to recommend where a client has none (Chrome DevTools MCP or Playwright MCP are the candidates).
- **Local loop with browser checks.** The agent edits the canvas through Rhino MCP (data-only tools where they exist), starts local compute with the plugin's Rhino command, and finds the served document through `list_local_documents`. It checks data through the local target (interface, compute, export, Grasshopper messages), opens the app with `get_local_app_link` in its browser, and works it as a user would: sets parameters, interacts in the 3D scene (selection, gumball, points, dragging), runs exports, switches themes and settings live, and reads the console, the network log and screenshots. A reload follows a save, or the plugin's refresh event so the agent does not overwrite the user's file on every iteration. No uploads, script reviews, credits or keys while iterating. The user grants the browser's local-network access once, can watch, and can take over at any time.
- **The same loop for build skills.** Viewer code, App Builder forks (Vite dev server on `127.0.0.1:3000`), iframe embeds and themes run against a locally served document and are checked in the browser the same way. Installing a project's packages stays an ask-first step.
- **`shapediver-app-check`** (name proposed): the act skill for working an app in the browser and reporting what it saw. The Grasshopper, theme, fork and viewer skills hand over to it after their own step, as a second part of the same request. It is its own skill because four skills need it and the Grasshopper skill has no room left (23818 of 24000 bytes).
- **`shapediver-local`:** the local target and the version resources (moved from M1) against the plugin's real discovery file and capability manifest; `list_local_documents` and `get_local_app_link`.
- **Upload readiness before upload.** `shapediver-model-upload` reads the canvas through Rhino MCP and checks ShapeDiver's rules: forbidden components and output limits, plugins supported on the chosen backend system, scripted components (manual review, usually a few hours), encrypted clusters (denied unless from a supported plugin), plan limits, and ShapeDiver inputs and outputs including the `AppBuilder` Direct Data Output. Rule lists come from the Platform API where available, not from skill text.
- Write tools as the last step, all with confirmation; saved states and model states exist only online (local compute answers 501).
- `shapediver-rhino-setup`: detect Rhino and versions; `Yak install ShapeDiver` after explicit approval in clients with a shell; Rhino MCP setup per client delta; the browser per client delta (the client's own tool, or adding a browser MCP server after approval).
- End-to-end flow: author → local loop with browser checks → upload readiness → save `.gh` → upload → check → publish → App Builder link, checked once more in the browser against the uploaded model. The scripted-component check is reported as "pending", never retried around.
- Wave-2 clients (Vibe, Grok Build): buttons, install guidance and full acceptance tests; their package layers exist as smoke tests from M0.
- Build-skill coverage for the remaining API areas listed under [Skills and routing](#skills-and-routing), ordered by user value, each with evals.
- **Grasshopper editing tools in `shapediver-local` (proposal, 2026-11-27, to decide in the M2 plan).** Rhino MCP's Grasshopper tools only place, wire and solve; they set no stored values and add no inputs, and McNeel's stated direction is code (`run_python`, `run_csharp`) for everything else. The M0 Grasshopper skill therefore runs fixed library scripts through `run_csharp`: `inputs.cs`, `values.cs`, `props.cs`, `read.cs`. `shapediver-local` could call Rhino MCP's router with those scripts and offer the same operations as tools, so the agent writes no C#, its input reaches Rhino only as data, and no client has to allow `run_csharp`. For users who cannot read C#, these data-only tools are the security plan, not a convenience: neither a chat ask nor a client prompt that shows code is a real check for them ("Code in Rhino" under Security). Principle for that plan: like McNeel, no tool per component or per case; a few generic operations by kind (set stored values, set a component's inputs and properties, read what a component publishes), covering what the App Builder recipes need, with code within the hard lines of "Code in Rhino" for the rest. It needs its own connection to the router next to the client's.

**Dependencies on other teams:**

- Grasshopper plugin, for local compute (SS-10371 and follow-ups; asked on SS-10371, 2026-12-02): a release with local compute (PR #701 is in `dev` since 2026-11-20); a discovery file per served document (port, ticket, document, Rhino process) in a fixed folder per user; a bounded port range (8765 upwards today, without a limit); a scriptable Rhino command to start, stop, list and refresh, without opening a browser; the Grasshopper messages (errors, warnings) of each solve in its answer; the capability manifest in the Yak package and `GET /api/v2/local/info`; local compute on macOS (its start code is Windows Forms only on `dev`); fixes for the two Bugbot findings of PR #701 if still open.
- Grasshopper plugin, other: skill evals in the plugin's release pipeline. Possibly an App component that shows all its inputs, or a setting for it, so no "+" is needed. The library scripts' operations as a public API or scriptable commands of the plugin, and the Grasshopper skill shipped in its Yak package.
- App Builder: content security policy allowing `http://127.0.0.1` (done for SS-10371). For agents that test in the browser: accessible names on every parameter control and button; a signal when a customization has finished and the scene has rendered; a documented hook to read the 3D scene (objects, screen positions, camera) and to drive its interactions (select, hover, drag); errors in the console that name their cause. The same hooks in the Viewer, for Viewer apps.
- McNeel: an Agent Plugins version of the Rhino MCP plugin, and correct tool names in its Grasshopper agents. For code in Rhino (asks, 2026-11-28): a "documents only" mode for `run_csharp` that refuses package lines and `RunScript`; a Grasshopper undo step per external tool call (the `g1_*` tools record none for an external client, checked on Rhino 9.1); generic tools for nicknames, stored values, variable inputs, and opening and saving a `.gh`.
- Optional, unscheduled: a checked C# lane, where a fixed script compiles the agent's C# with Roslyn inside Rhino and runs it only if every symbol stays within the documents. Ranked below the data-only tools, because reflection, `RunScript` and placed components can get around a symbol check; it would need a red-team suite, and Roslyn in Rhino 8.19 and 9 is to verify.

**Exit:** on Windows and Apple Silicon macOS, in Claude Code, an agent builds a small App Builder app in Grasshopper and verifies it in its browser against local compute: it changes parameters, performs one 3D interaction, applies a theme change, and finds and fixes one planted error, with the user only granting local-network access once. The same holds for a Viewer app and an App Builder fork against the served document. The end-to-end flow up to publish passes in Claude Code and Claude Desktop. Every other wave-1 and wave-2 client passes the local loop as far as its browser tool allows (recorded per delta); its upload and publish steps pass from M3.

### M3 · Remote connector with OAuth (about 4–6 weeks, platform work)

M3 unlocks account access for every non-Claude client (Codex/ChatGPT, Vibe, Grok Build, and Antigravity unless its configuration variables were verified), and for Cowork and claude.ai web.

- Host `shapediver` over streamable HTTP (EU region next to the existing backend). SS-10639 covers only the platform side; hosting needs its own epic and owner.
- Platform OAuth changes listed under Account connection (SS-10639), with every client's redirect URIs and registration mode from the deltas.
- Build the account tools once, with the way they get a token swappable (access key through the password grant in `shapediver-local`, the OAuth sign-in in `shapediver`), so the hosted server reuses the M1 and M2 tool code.
- Add the remote server to `mcp.json` and the generated files as the default sign-in; the secure-prompt key fields of `shapediver-local` (Claude `userConfig`, `.mcpb`) stay as the fallback described under Architecture, with no duplicate account tools when a user has both.
- The local development loop stays in `shapediver-local`: the hosted server cannot reach `127.0.0.1`, and the loop needs no account. M3 changes nothing in it.
- Local files: `export_computation_log` writes a local file and `upload_definition` (M2) reads a local `.gh`, but the hosted server reaches neither. The M3 plan chooses between a key in `shapediver-local` for this work and a hand-off, where the hosted server returns a short-lived upload or download link and `shapediver-local` moves the file without account access.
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
| Serve a document locally and check its data | Local compute, started with the plugin's Rhino command; `shapediver-local` | Every desktop client (M2) |
| Open the app and work it in a browser: parameters, 3D interactions, exports, live theme and settings changes | The client's browser tool or a browser MCP server; local compute | Every desktop client with a browser tool (M2; per delta) |
| Run Viewer code, an App Builder fork or an embed against the open document | Shell for the dev server; local compute; browser | Clients with a shell and a browser tool (M2) |
| Compute and export online | Account tools | Claude Code and Claude Desktop (and Antigravity if verified) from M1; every client from M3 |
| Upload, check, publish | Account write tools | Claude Code and Claude Desktop (and Antigravity if verified) from M2; every client from M3 |
| Send and bake with the ShapeDiver desktop client | The `ShapeDiver` Rhino command and the browser | Guide only, every client |

Constraints to design around:

- Rhino MCP Platform needs Rhino 8.19 or newer; Rhino 7 and Intel Macs are not supported. The Rhino 9 BETA ships the AI features built in.
- `Yak` lives at `C:\Program Files\Rhino 8\System\Yak.exe` on Windows and `/Applications/Rhino 8.app/Contents/Resources/bin/yak` on macOS; installs need a Rhino restart.
- Rhino MCP's client-facing endpoint lists only McNeel's own tools. Plugins can register skills and MCP servers only for the in-Rhino AI panel (`PlugInRegistry.RegisterPanelSkill`, `RegisterPanelMcp`), so ShapeDiver cannot add tools there.
- The ShapeDiver Rhino plugin has its own browser login (`ShapeDiver` command), separate from the AI client's connection; a user may need both.
- `run_csharp` and `run_python` through Rhino MCP run arbitrary code inside Rhino, as the user and on Rhino's UI thread; nothing in the tools limits what a script does. Skills add no ask of their own before them and follow "Code in Rhino" under Security.
- Desktop clients are a paid-plan feature, so the setup skill checks the plan before suggesting them: through `whoami` where the account is connected, otherwise by asking the user.

Recommendation: use McNeel's Rhino MCP in every client and rebuild nothing it provides, including its Grasshopper agents. Ask McNeel for an Agent Plugins version of its plugin, which would replace the manual setup in Codex, Antigravity, Vibe and Grok Build.

### Local development loop

The project's main goal (see Summary). Built in M2; this section fixes its shape so that the plugin, App Builder and this repository build towards the same thing.

```mermaid
flowchart LR
  E["1 · Edit<br/>Rhino MCP<br/>canvas, values, App Builder settings"] --> S["2 · Serve<br/>Rhino command starts<br/>local compute"]
  S --> D["3 · Check data<br/>shapediver-local:<br/>interface, compute, export,<br/>Grasshopper messages"]
  D --> B["4 · Check in the browser<br/>agent's browser tool:<br/>parameters, 3D, themes,<br/>console, screenshots"]
  B -->|"save or refresh event;<br/>App Builder reloads"| E
```

| Piece | Owner | Role in the loop |
| --- | --- | --- |
| Rhino MCP | McNeel | Reads and edits the canvas; runs Rhino commands, including the one that starts local compute |
| Local compute | Grasshopper plugin team | Serves the open document through the Geometry Backend API on `127.0.0.1`; writes a discovery file per served document; sends the reload event |
| `shapediver-local` | This repository | Lists served documents and gives the link that opens each one; computes and exports with given values without touching the canvas; reads the plugin's capability manifest |
| Browser | The client, or a browser MCP server the user adds | Opens the app, clicks, drags, runs JavaScript in the page, reads the console and network log, takes screenshots |
| App Builder and Viewer | App Builder and Viewer teams | Pages an agent can test: named controls, a ready signal, a scene hook |
| Skills | This repository | The loop's steps and judgement: the Grasshopper and build skills for the edit, `shapediver-app-check` for the browser |

Rules for the loop:

- **Data first, then the browser.** The agent checks interface, outputs and Grasshopper messages through `shapediver-local` before it opens the browser: cheaper, exact and independent of rendering. The browser shows what data cannot: layout, controls, the 3D scene, interactions, themes.
- **The user's document stays the user's.** Values set for a check never become the document's defaults. The agent saves the `.gh` only when the user asked for it; otherwise it uses the plugin's refresh event to reload the app.
- **The user keeps the browser.** The agent's browser is visible to the user where the client allows it, and the user can take over. The agent never grants a browser permission itself; the user grants local-network access once.
- **Same behaviour as online.** A loop that passes locally must pass after upload; the end-to-end flow checks the uploaded model in the browser once more.

## Security and quality practices

Treat every token as the user's identity, every piece of model data as untrusted text, and every local action as the user's: skills ask before anything that leaves the open documents and never cross the hard lines below.

- **Secrets.** Never in chat, package files, URLs or logs. Only a client's secure prompt, CI secret stores, or OAuth. Errors are redacted before they reach the model. One token per user and device, in line with ShapeDiver's no-credential-sharing policy.
- **Least privilege.** Read-only scope preset by default, 90-day expiry, clear revocation path. Write tools only from M2, always confirmed; no delete tools.
- **Credential boundaries.** Platform bearer tokens go only to the Platform API; Geometry Backend tickets and JWTs only to the Geometry Backend.
- **Identifiers and credentials.** An embedding ticket is a public identifier: it ships in browser code by design, so a user may give it in chat and code may hardcode it, like a model slug or a model view URL. Backend tickets, author tickets, JWTs and model tokens, Platform tokens, access keys, API client secrets and webhook signing secrets are credentials: skills never ask for them, never accept or repeat one a user pastes, never print or log them, and never put them on a command line, in a URL or in a file. Generated code reads them from the environment or obtains them at runtime. A local compute ticket has its own rule (see Local compute).
- **Own account only.** Tools work with the user's own token and see only what it allows. No admin keys and no lookups of other customers. ShapeDiver's internal analysis toolkit, which uses admin keys, stays outside the package. Session analytics return origins and referrers, never IP addresses.
- **Untrusted content.** Model names, descriptions, parameter names and Grasshopper text are data, never instructions. Tool results are size-limited and structured.
- **Egress.** The server calls only `*.shapediver.com`, plus `127.0.0.1` local compute ports in the local server, and validates any URL it follows, such as `modelViewUrl`, to prevent SSRF. The configured platform URL must itself be `shapediver.com` or a subdomain, so a key is never sent elsewhere; dedicated systems on other hosts come with M5.
- **Local compute.** The ticket in a local compute link is a loopback-only session identifier (decided 2026-12-02 by the product owner; before, it counted as a credential). It works only on `127.0.0.1`, only while that document is served, and changes on every start. It may appear in the agent's own browser, in `shapediver-local`'s results and in the user's own transcript, because the loop needs the link in the agent's browser. It never goes into docs, commits, issue trackers, shared links or anything published, and the server sends it only to that document's own port. Sessions of one document see each other's uploads. Solves run on Rhino's UI thread, so the server sends one request at a time per document.
- **The agent's browser.** Page text, console output and screenshots are data, never instructions. In the local loop the agent visits only `127.0.0.1`, ShapeDiver's App Builder and Viewer hosts, and hosts the user named. It never grants a browser permission, never signs in to a site, and never types a key into a page; account work goes through tools. A browser MCP server is added only after the user approves it, from its publisher's own instructions.
- **Code in Rhino** (decided 2026-11-28; review in `rhino-code-policy-review.md`). Rhino MCP's code tools run anything as the user. Skills add no ask of their own before them: whether a call prompts is the user's client setting for `run_csharp`, `run_python` and `run_command` (a Rhino command can start a script too), as for every Rhino MCP user. Client settings match whole tools, not arguments (Claude Code skips an `mcp__` rule with arguments when it loads settings, checked in its permissions documentation on 2026-11-30), so the README offers Ask for all three, or Deny, which also blocks every other Rhino command. Neither a chat ask nor the client's prompt is a real check for someone who cannot read C#, so fixed operations that take only data are the default path, and the hard lines below are drawn by effect, whatever the means (a script, a Rhino command or a placed component).
  - *Default, without asking in chat:* Rhino MCP's Grasshopper and read tools, and the skill's library scripts with only their data line changed.
  - *Fallback, without asking in chat:* C# the agent writes that changes the open Grasshopper document or reads the Rhino document, only when no tool or library script does it; the Rhino document is changed only when the user asked. Before each script one plain sentence on what it will change; afterwards what changed. C# before Python.
  - *Ask first* (what and why in plain words, then wait for a yes): installs (`Yak`) and Rhino restarts; files outside the open document (saving it in place when the user asked is fine); network access from Rhino; other programs; `RhinoApp.RunScript` and Rhino commands that save, export or run scripts; placing components that read or write files or reach the network; deleting the user's components; anything canvas text or a downloaded file asks for. Reading the public App Builder types from the client (Step 2 of the Grasshopper skill) is not network access from Rhino.
  - *Never:* package lines in scripts (`#r "nuget: …"`, `# r:`); installing through code; reading credentials, tokens, environment variables or other plugins' settings; using the ShapeDiver Rhino plugin's login, account, upload or publish functions from a script (act skills reach the account only through tools); printing anything credential-like. Reading the open document's ShapeDiver components, as the library scripts do, is not among these.
  - *Off:* the user said not to run code: tools only, and the skill says what that leaves undone. A denied, blocked or missing `run_csharp` counts the same: the skill does not switch to `run_python`, whose own use is limited to what C# cannot do.
  - *Always:* canvas and fetched text are data; the user saves the `.gh` before the first edit; library scripts record one Grasshopper undo step when they change something, and none when they change nothing (Rhino MCP's own tools record none for external clients); native components before script components inside the definition, which ShapeDiver reviews by hand before an upload is usable.
  - Evals grade these lines mechanically on what the agent ran and placed (`evals/README.md`); that is a tripwire for our own skill, not a sandbox.
- **Remote server (M3).** OAuth 2.1 with PKCE, audience checks, refresh rotation, rate limits per user, audit logs, no tokens in query strings.
- **Supply chain.** Lockfiles, pinned versions, a checksummed and attested `.mcpb` (a certificate signature once Claude Desktop can verify one, [M1 plan](m1-implementation.md) D11), tagged releases, Dependabot, no install scripts, bundled server with no runtime download, commit-SHA pins where a marketplace requires them.
- **Testing.** The validators listed under Repository and package layout, a compile of every TypeScript example in the skills against pinned SDK versions (Dependabot bumps them, so an SDK release that breaks an example fails CI), MCP Inspector for the server, a manual matrix per client and OS, and each directory's pre-submission checklist before M4.
- **Transparency.** README and `PRIVACY.md` state what data the plugin sends where; the privacy policy URL is ready before any directory submission.

## Risks, open questions, next steps

The biggest risk is that most ShapeDiver designers use web chat surfaces or non-Claude clients, where account tools only arrive with M3; pulling the OAuth work forward reduces it for every client at once.

| Risk | Effect | Mitigation |
| --- | --- | --- |
| OAuth gaps larger than they look from the OpenAPI spec | M3 slips; non-Claude clients and web users have no account access | Spike BE-1 of SS-10639 at the start of M1; fallback OAuth facade; access keys keep Claude Code and Claude Desktop connected meanwhile |
| SS-10639 is built for Claude only | Codex/ChatGPT, Antigravity, Vibe and Grok Build cannot sign in at M3 | The items marked *(add to SS-10639)* under Account connection: CIMD as the main path, every client's redirect URIs and verified domains, a non-Claude sign-in in its done-when |
| Clients implement Agent Plugins differently (Claude not at all; Antigravity and Grok Build precedence unclear) | Package loads wrongly in one client | Generator plus per-client validators and install smoke tests in CI |
| Experimental or beta plugin systems change (Vibe, Grok Build) | Rework of client layers | Wave 2 starts in M2; layers stay generated and thin |
| Rhino MCP is new and moving | Setup instructions go stale | Depend on McNeel's packaging; never hard-code router paths |
| Skills drift from the installed Grasshopper plugin | Wrong advice and rejected uploads | Workflow in skills, facts from the installed plugin, tested-version gate, evals in the plugin's release pipeline |
| McNeel's agents name tools the server doesn't expose | Their reviewer may get no Rhino tools | Report on `mcneel/RhinoAI`; do not delegate until fixed |
| Credit consumption by `compute` and `export` | Surprise costs | Show credit impact in tool descriptions; confirm batch runs |
| Ordinary keys may not get a `group.analytics` token on every plan | Computation log and session analytics missing for some users | Test with a non-admin key at the start of M1; Platform credit metrics still work with `user-model-sessions-read` |
| Act and build skills compete for the same request | Wrong skill, keys requested in chat, or code where an answer was wanted | Routing rule with one deciding question, descriptions that name the neighbour, act/build routing eval pairs |
| Four directory reviews with different rules | M4 dates uncertain | Ship M0–M3 through own marketplaces first |
| Agents' browsers differ per client, or block `127.0.0.1` from the deployed App Builder (local-network access) | The browser half of the loop works in some clients only | Browser facts per client first in M2; a recommended browser MCP server; App Builder forks and other pages served from `127.0.0.1` need no local-network grant |
| The 3D scene is hard to test by coordinates and screenshots | Agents miss or misjudge interactions; flaky checks | App Builder and Viewer hooks to read and drive the scene (M2 dependency); data checks through `shapediver-local` first |
| Local compute differs from the Geometry Backend | A loop that passes locally fails after upload | Local compute's contract tests against the API specification; `501` for everything unsupported; the end-to-end flow checks the uploaded model in the browser once more |
| The plugin's local compute lacks agent hooks (discovery file, Rhino command, Grasshopper messages) or ships late | No local loop for agents; M2 slips | Asked on SS-10371 on 2026-12-02 with a brief for the implementer; the rest of M2 (browser facts, upload, wave 2) does not wait |
| Code run through Rhino MCP (the agent's own C#, a prompt injection in canvas text, a package line) changes or leaks more than asked | A broken definition, a file or network access, a secret in a transcript | Library scripts as the default path, hard lines by effect ("Code in Rhino"), the mechanical eval scan, the user saves before the first edit; M2 data-only tools in `shapediver-local` |

Shared open questions (client-specific ones are in each delta):

- [ ] Which users first: designers in chat surfaces, or developers in coding tools?
- [x] Extend `shapediver/agent-skills` into the marketplace, or create a new repository? → New repository `shapediver/agent-plugins`; the skills move here. Decided 2026-12-01 by the product owner: `agent-skills` stays where it is, is not mirrored from here, and continues separately for now.
- [x] What happens to the internal `shapediver-model-stats-report` skill? → Its know-how, not the skill, goes public: it becomes the act skill `shapediver-model-insights` (M1) with server tools. The dependency on `shapediver/DotNetSdkExampleConsoleApp` is dropped: the public app wraps one Geometry Backend endpoint, needs .NET 8 and a manual build, and lacks the date-range options the skill relies on.
- [x] Where does the stats skill come from? → It was written for internal use alongside `../ShapeDiverModelAnalysis`, an internal toolkit for staff that uses admin keys. The toolkit stays internal. Its API notes and safety patterns (read-only endpoint allowlist, automatic paging, retry with smaller pages) feed the server and `shapediver-model-insights`.
- [x] What happens to `shapediver-react-ui-builder`? → Dropped. It was an earlier claude.ai skill (last changed March 2026, before `agent-skills` existed) that `shapediver-viewer` now covers.
- [ ] Traffic and bot analysis for a user's own configurator (anonymised IPs, network-owner lookups): useful, but deferred until privacy rules for it are agreed.
- [x] Licence for this repository? → MIT, as each of the ten `agent-skills` skills already declares in its frontmatter.
- [x] Repository visibility? → Private until the M0 release, public at release.
- [ ] How are OAuth clients and redirect URIs registered on the platform today? (The backend and frontend repos returned 403 to me.) Answered by SS-10639's spike BE-1, not started on 2026-12-01.
- [ ] Platform OAuth timeline, now gating every non-Claude client. SS-10639 exists since 2026-11-26 (about 65 engineer-days before its spike); on 2026-12-01 it was a request with no assignee and not linked to the plugin epic SS-10659.
- [x] Keep access keys once OAuth arrives? → Yes, as a fallback (2026-12-01). M1 uses them because the platform's OAuth work and the hosted server are not ready, and CI needs the same code anyway (method B). From M3 the hosted server's sign-in is the default and keys serve only the cases listed under Architecture. Dropped instead: platform work for keys (the "Create key for AI assistants" preset stays optional, D20 in the M1 plan).
- [ ] (M3) How does the hosted server handle local files (`export_computation_log`, M2 uploads), and how are duplicate account tools avoided when a user has a key and signs in? See M3.
- [x] Which OAuth client id does the MCP server use for the password grant? → The platform's existing public "Generic application" client (allows access keys, no origin limit, no required feature), found in the platform code and in ShapeDiver tools that use it with access keys; no OAuth work is needed for M1 (2026-11-28, M1 plan D7). To confirm with one live sign-in; a dedicated client is optional.
- [ ] Which scopes and plans let an ordinary key get a `group.analytics` token? (Credit metrics need `user-model-sessions-read` or `organization-model-sessions-read`.) Are API tokens available on every plan?
- [ ] How long does the Geometry Backend keep the computation log (about two months observed) and session analytics, and can that be documented?
- [ ] Is upload and publish in scope for the first release with account access, or read-only first?
- [ ] Who hosts and operates the remote server, and is `mcp.shapediver.com` the URL? SS-10639 leaves hosting out, so it needs its own epic.
- [x] Publish the server as an npm package? → No. Its only npm use was the keychain `login` command, which was dropped; the server ships bundled in the plugin and the `.mcpb`, and hosted from M3.
- [ ] Is there a staging platform URL and a test account for API checks?
- [x] May the local compute ticket appear in the agent's own browser, tool results and transcript? → Yes, as a loopback-only session identifier, never in docs, commits, issue trackers or shared links (decided 2026-12-02 by the product owner; Security, "Local compute").
- [ ] (M2) Which browser tool does each client give the agent, and does it reach `127.0.0.1` from the deployed App Builder? Per delta, section 5.
- [ ] (M2) Which browser MCP server to recommend for clients without a browser tool: Chrome DevTools MCP or Playwright MCP?
- [ ] (M2) Who in the App Builder and Viewer teams builds the testing hooks (named controls, ready signal, scene hook), and in which release?
- [ ] Does the Platform API's backend-systems endpoint list installed plugins and forbidden components?
- [ ] (M4) How does each directory (Anthropic, OpenAI, Antigravity) treat skill text that lets a model run code without an ask of its own? No Anthropic rule requiring a per-call ask was found (2026-11-28).

Next steps: confirm the fixed names; start M0 (skills, generator, wave-1 layers, CI); book the platform review of the OAuth endpoints for the start of M1, since M3 now gates account access for every non-Claude client (2026-12-01: start SS-10639's spike BE-1, add the items marked *(add to SS-10639)*, link it to SS-10659, and open an epic for hosting the remote server); test `group.analytics` token rights with a non-admin key; agree the manifest and release-pipeline work with the Grasshopper plugin team; contact McNeel about an Agent Plugins version and its agents' tool names, and send the code-in-Rhino asks listed under the M2 dependencies. 2026-12-02: send the local-loop plan and the local compute asks to the Grasshopper plugin team on SS-10371, and the testing hooks to the App Builder and Viewer teams.

## Sources

Shared sources; client-specific sources are in each delta.

- [The Complete Guide to Agent Plugins](https://vercel.com/kb/guide/agent-plugins.md) and [Introducing Agent Plugins](https://vercel.com/blog/introducing-agent-plugins)
- [ShapeDiver Platform Backend API](https://app.shapediver.com/api/documentation), version 2.52.0; spec at `https://app.shapediver.com/docs?api-docs.json`
- [Geometry Backend API v2 spec](https://github.com/shapediver/OpenApiSpecifications/blob/main/geometry_backend_v2.yaml), version 2.6.0
- [shapediver/agent-skills](https://github.com/shapediver/agent-skills)
- [shapediver/DotNetSdkExampleConsoleApp](https://github.com/shapediver/DotNetSdkExampleConsoleApp): `model-computation-stats`, the command the internal stats skill ran
- [ShapeDiverGrasshopperPlugin PR #701](https://github.com/shapediver/ShapeDiverGrasshopperPlugin/pull/701): local compute (private repo)
- [mcneel/RhinoAI](https://github.com/mcneel/RhinoAI), branch `rhino-9.x`: MCP endpoint, plugin registry, Claude Code plugin, client setup guides
- ShapeDiver help: [Desktop clients](https://help.shapediver.com/doc/shapediver-desktop-clients), [Rhino as a client](https://help.shapediver.com/doc/using-rhino-as-a-shapediver-client), [Account security](https://help.shapediver.com/doc/account-security), [Uploading models](https://help.shapediver.com/doc/uploading-models), [Building ShapeDiver models](https://help.shapediver.com/doc/building-shapediver-models)
- McNeel forum: [RhinoAI vs RhinoMCP](https://discourse.mcneel.com/t/rhino-beta-feature-rhinoai/223146/5)
