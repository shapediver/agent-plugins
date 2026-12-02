# ShapeDiver Agent Plugin — Grok Build delta

Read the [main plan](../main-plan.md) first. This document lists only what differs for xAI Grok Build, in the same section order as every client document. Where it disagrees with the main plan, it wins for Grok Build only.

## 1. Status and surfaces

Wave 2. Grok Build entered early beta on May 25, 2026 and got its plugin marketplace on June 11, 2026. The official surface is the CLI on macOS, Linux and Windows, plus ACP so editors can drive it. The desktop apps found so far are community projects; an official desktop app is to verify.

| Surface | Skills | Account tools | Rhino MCP | Install path |
| --- | --- | --- | --- | --- |
| Grok Build CLI | Yes | None before M3; remote server (M3) | Yes (section 5) | `grok plugin install <path> --trust`; marketplace after listing |
| Editors via ACP | Same as CLI | Same as CLI | Same as CLI | Uses the CLI's `~/.grok` setup |

## 2. Package layer

Grok Build uses a Claude-like layout: `skills/`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json` and `.lsp.json`, with an optional manifest that adds metadata or overrides component paths. Whether it reads the Agent Plugins root `plugin.json` and `mcp.json` is to verify.

| File | Content |
| --- | --- |
| `skills/` (portable core) | Loaded as is |
| `plugins/shapediver/.grok-plugin/plugin.json` (generated) | Name, version, description. Not read while the root `plugin.json` exists |
| `plugins/shapediver/.mcp.json` (generated, shared with Claude Code) | `shapediver-local` with `${CLAUDE_PLUGIN_ROOT}`, which Grok expands; no `${user_config.*}`, because Claude's key mapping lives in the Claude manifest |
| `.grok-plugin/marketplace.json` (repo root) | Marketplace for self-hosted installs |

Rules specific to Grok Build:

- **`.mcp.json` carries no keys.** Grok Build reads `.mcp.json` (the root `plugin.json` wins, so no Grok override applies). The generator therefore keeps `${user_config.*}` out of it, and the MCP config check fails if it appears. As a second guard, the server treats any unexpanded `${...}` value as absent (main plan).
- Grok Build also picks up MCP servers from `~/.claude.json`, `.cursor/mcp.json` and project `.mcp.json` files; the setup skill checks for a duplicate `shapediver` server.
- `hooks/hooks.json` stays empty (main plan rule).
- Validate with `grok plugin validate .` and inspect with `grok inspect --json`.

## 3. Install and dashboard button

- **Before listing (M2–M3):** "Add to Grok Build" shows a clone command plus `grok plugin validate` and `grok plugin install ./plugins/shapediver --trust`; or, since v0.1.0, `grok plugin marketplace add shapediver/agent-plugins` and `grok plugin install shapediver@agent-plugins --trust`.
- **After listing (M4):** submit a pull request to `xai-org/plugin-marketplace` adding a remote source pinned to a full 40-character commit SHA (Grok verifies the pin after cloning). Users then run `/marketplace` or `grok plugin install shapediver`.
- Every release needs a new pinned SHA in that pull request; the release process in the main plan includes it.

## 4. Account connection

**M1.** No account access before M3; skills, Rhino authoring and local compute work without an account. No per-plugin secret prompt is documented.

**M3.** Grok prompts users to connect their account for plugins with hosted MCP servers; the redirect URI must be registered on the platform (to verify).

## 5. Rhino and local workflows

- **Rhino MCP:** users who configured Rhino MCP for Claude Code at user scope may get it automatically, because Grok reads `~/.claude.json`. Otherwise add it with `grok mcp add` and the command `MCPConnect` prints (syntax to verify).
- **ShapeDiver Grasshopper plugin:** `Yak` through Grok's shell after explicit approval.
- **Local compute:** reachable from the CLI through `shapediver-local`.
- **Browser for the local loop (M2):** no built-in browser tool is known; the user adds a browser MCP server with `grok mcp add` (main plan, M2). To verify.

## 6. Client-only features

None planned. Grok supports commands, agents, hooks and LSP servers, but ShapeDiver ships only skills and MCP servers.

## 7. Milestone deltas

| Milestone | Grok-specific work | Exit |
| --- | --- | --- |
| M0–M1 | Generated `.grok-plugin/plugin.json`; shared `.mcp.json` without keys (smoke test only) | `grok plugin validate` clean; `grok inspect` lists the skills and one `shapediver-local` |
| M2 | Dashboard button; Rhino MCP guidance | Local loop (authoring, local compute, upload readiness) in Grok Build on Windows and Apple Silicon macOS; upload and publish from M3 |
| M3 | Redirect URI registered | Account connects through sign-in |
| M4 | Pull request to `xai-org/plugin-marketplace` | Listed in the official marketplace |

## 8. Acceptance tests

Grok Build CLI on Windows and Apple Silicon macOS: validate, install, `grok inspect` shows one `shapediver-local` server (`shapediver` is the M3 remote) with no Claude placeholders, skill routing, "not connected" message before M3, local compute verification, Rhino MCP connection; from M3: account connection, "list my models", upload flow.

## 9. Open questions

- [x] Does Grok Build read Agent Plugins `plugin.json`? Yes: with only the root `plugin.json` left, `grok plugin validate` reads it (grok 1.0.92, 2026-11-28). `mcp.json` is not checked yet (M3, when the plugin has servers); until then the Grok layer stays as generated.
- [x] Facts from grok 1.0.92 (CLI, macOS, 2026-11-28): `grok plugin validate .` passes on our plugin (part of `npm run validate:clients`); `grok plugin install <folder> --trust` copies it to `~/.grok/installed-plugins/` and `grok inspect --json` lists all 11 skills as plugin skills; Grok also loads the user's Claude Code skills and MCP servers (`~/.claude`, `~/.claude.json`), so a routing eval in Grok needs a clean profile; `grok -p` runs headless; a grok.com login works, and other model providers can be added as `[model.<key>]` with `base_url` and `env_key` in `~/.grok/config.toml`.
- [x] Does Grok Build read Agent Plugins `plugin.json` and `mcp.json`? → Partly, checked in source (`xai-org/grok-build` at `2bdd1d6`, `xai-grok-agent/src/plugins/manifest.rs`), not yet with the CLI: Grok reads the first of `plugin.json`, `.grok-plugin/plugin.json`, `.claude-plugin/plugin.json` and ignores unknown fields, so it loads our root `plugin.json` and **never reads `.grok-plugin/plugin.json`**. It does not read `mcp.json`; its MCP default is `.mcp.json`. **Decided 2026-11-28 (M1 plan, D5), confirmed with grok 1.0.92 and a clean `HOME`:** Grok loads `.mcp.json` because the root `plugin.json` wins; with the root `plugin.json` removed it reads `.grok-plugin/plugin.json` and loads both files. `.mcp.json` is now client-neutral and `client-config/grok/` is gone. Earlier text: the M1 generator writes `client-config/grok/mcp.json` and points `.grok-plugin/plugin.json` at it as planned, but that override is shadowed, so Grok loads Claude's `.mcp.json`. There `${CLAUDE_PLUGIN_ROOT}` expands, and `${user_config.*}` stays literal (Grok expands `${VAR}` from the environment and leaves unknown names as they are, `xai-grok-config/src/loader.rs`), so only the server's second guard (unexpanded `${...}` counts as absent) keeps it safe, and the acceptance test "no Claude placeholders" fails. The Agent Plugins schema forbids `mcpServers` in the root `plugin.json`. A way out to decide: keep `.mcp.json` free of `${user_config.*}` and give Claude its env mapping through `mcpServers` in `.claude-plugin/plugin.json`, which Claude loads after `.mcp.json` and which replaces a server of the same name.
- [x] Can the optional manifest override the MCP config path? → Yes, field `mcpServers` (a path or an inline map), resolved against the plugin root with a containment check; the default is `.mcp.json` (same source). It only takes effect in the manifest Grok actually reads (see above). To verify with `grok plugin validate` and `grok inspect --json` once the CLI is available.
- [x] Which plugin-root variables does Grok expand in MCP configs? → `${GROK_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_ROOT}` (and the `_DATA` pair), not `${PLUGIN_ROOT}` (`xai-grok-config/src/mcp_servers.rs`). The generated Grok file uses `${GROK_PLUGIN_ROOT}`.
- [ ] Is there an official Grok Build desktop app?
- [x] Command to add a self-hosted marketplace. → `grok plugin marketplace add shapediver/agent-plugins`, then `grok plugin install shapediver@agent-plugins --trust` (grok 1.0.92, macOS, an isolated home, 2026-12-01, v0.1.0). Grok names the marketplace after the repository, not after `name` in our marketplace file, so `shapediver@shapediver` fails with "Unknown marketplace". The setup skill's Grok reference now gives this as the main install path. The user guide (`09-plugins.md` in `xai-org/grok-build`) gives the general form `grok plugin marketplace add <owner/repo | git URL | local path>`.
- [ ] (M1) Rhino MCP's code tools: the default approval for an MCP tool such as `run_csharp` or `run_python`, whether the prompt shows the tool's arguments, whether an auto mode skips the prompt, and whether the tool's destructive hint changes any of this. Until verified, the plugin README says how to set these tools to Ask or Deny (main plan, "Code in Rhino").
- [ ] (M2) Browser for the local development loop: which browser tool the agent has here, whether it opens the deployed App Builder against `127.0.0.1` (local-network access prompt, and whether the user's one-time grant persists), whether it runs JavaScript in the page, reads the console and network log, screenshots the WebGL canvas, and clicks or drags at coordinates in it.

## 10. Sources

- [Grok Build overview](https://docs.x.ai/build/overview)
- [Grok Build Plugin Marketplace announcement](https://x.ai/news/grok-plugin-marketplace)
- [xai-org/plugin-marketplace](https://github.com/xai-org/plugin-marketplace) (layout, SHA pinning)
- [Grok Build guide](https://freakyjolly.com/grok-build-guide/) (MCP config sources)
- [xai-org/grok-build](https://github.com/xai-org/grok-build): plugin manifest loading (`crates/codegen/xai-grok-agent/src/plugins/manifest.rs`), MCP variable expansion (`crates/codegen/xai-grok-config/src/mcp_servers.rs`, `loader.rs`), plugins user guide (`crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md`)
