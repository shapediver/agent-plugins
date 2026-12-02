# ShapeDiver Agent Plugin — Mistral Vibe delta

Read the [main plan](../main-plan.md) first. This document lists only what differs for Mistral Vibe, in the same section order as every client document. Where it disagrees with the main plan, it wins for Vibe only.

## 1. Status and surfaces

Wave 2. Mistral's plugin support is marked experimental and may change between releases, so Vibe joins once the package format is proven with wave 1 (M2).

| Surface | Skills | Account tools | Rhino MCP | Install path |
| --- | --- | --- | --- | --- |
| Vibe CLI | Yes | None before M3; remote server (M3) | Yes, manual config (section 5) | Plugin folder in `~/.vibe/plugins/` |
| Vibe Desktop | To verify (shares the CLI's plugins?) | To verify | To verify | To verify |
| VS Code extension | To verify | To verify | To verify | To verify |
| Vibe Code web, Work mode | Not from this package (cloud sandbox) | Remote server via connectors, to verify (M3) | No | n/a |

## 2. Package layer

Vibe reads Agent Plugins 1.0 natively and strictly; the portable core needs no Vibe file.

- `plugin.json` `$schema` must be exactly the 1.0.0 URL; an Agent Plugins `plugin.json` takes precedence over the `.claude-plugin` and `.codex-plugin` markers, so the multi-client package loads.
- `mcp.json` must carry the exact 1.0.0 `$schema` and only `mcpServers`, or Vibe loads none of its servers. From M3 the remote `shapediver` entry carries the `extensions["com.openai"].auth` block the [Codex delta](codex-delta.md) needs; whether Vibe accepts an `extensions` key inside a server entry is to verify before that block is added. The `sse` transport is not supported, and `${PLUGIN_ROOT}` expands in `args`, `env` and `cwd` but not in `command`.
- Without an `ai.mistral.vibe` extension Vibe loads only `skills/` and `mcp.json`, which is all ShapeDiver needs. Optional later: `extensions."ai.mistral.vibe"` with `schemaVersion: 1`, `displayName: "ShapeDiver"`, `toolNamespace: "shapediver"`.
- Skills appear as `/shapediver:<skill-name>`.
- If a user's `config.toml` defines an MCP server with the same name as ours, Vibe disables the plugin's server; server names stay `shapediver` and `shapediver-local` and the setup skill checks for clashes.

## 3. Install and dashboard button

Vibe has no documented install-from-Git command; a plugin is a folder in `~/.vibe/plugins/<name>/` (user) or `./.vibe/plugins/<name>/` (trusted project). "Add to Mistral Vibe" therefore shows:

- a copyable sparse-checkout command that places `plugins/shapediver` into `~/.vibe/plugins/shapediver`, then `/reload-plugins`;
- or, for users who already have the Claude plugin, `/vibe:import`.

Vibe pins plugin content per session, so updates need `/reload-plugins` or a new session.

## 4. Account connection

**M1.** No account access before M3; skills, Rhino authoring and local compute work without an account. Vibe has no per-plugin secret prompt.

**M3.** Users sign in to the remote server with `/mcp login shapediver`. The redirect URI Vibe uses must be registered on the platform (to verify).

## 5. Rhino and local workflows

- **Rhino MCP:** Vibe also loads Claude Code plugins (skills and MCP servers), so McNeel's `cc-plugin` copied into `~/.vibe/plugins/` may work; its launcher path uses `${CLAUDE_PLUGIN_ROOT}`, which Vibe may not expand (to verify). Otherwise add the router to Vibe's `config.toml` with the command `MCPConnect` prints.
- **ShapeDiver Grasshopper plugin:** `Yak` through Vibe's shell after explicit approval.
- **Local compute:** reachable from the CLI through `shapediver-local`.
- **Browser for the local loop (M2):** no built-in browser tool is known; the user adds a browser MCP server to Vibe's `config.toml` (main plan, M2). To verify.

## 6. Client-only features

- Knowledge folders (`ai.mistral.vibe/knowledge/`) could carry the bundled version notes as an alternative to skill references; not planned.
- No hooks, subagents, libraries or connectors.

## 7. Milestone deltas

| Milestone | Vibe-specific work | Exit |
| --- | --- | --- |
| M0–M1 | None; the portable core already loads (smoke test only) | Plugin appears in `/plugins` with no "Not loaded" entries |
| M2 | Dashboard button and install instructions; Rhino MCP guidance | Local loop (authoring, local compute, upload readiness) in Vibe CLI on Windows and Apple Silicon macOS; upload and publish from M3 |
| M3 | Redirect URI registered | `/mcp login shapediver` connects |

## 8. Acceptance tests

Vibe CLI on Windows and Apple Silicon macOS: plugin loads with no warnings in `/plugins`, skill routing, "not connected" message before M3, local compute verification, Rhino MCP connection; from M3: account connection, "list my models", upload flow. Vibe Desktop and VS Code once section 1 is verified.

## 9. Open questions

- [x] Facts from Vibe 3.1.5 (CLI, macOS, 2026-11-28): installed with `uv tool install mistral-vibe`; Vibe detects our package as the Agent Plugins 1.0 format from the root `plugin.json` (`$schema` accepted), and its own loader (`vibe.core.plugins.inspection.inspect_plugin`) reports it valid with 11 skills and no diagnostics; copied into `~/.vibe/plugins/shapediver`, a headless `vibe -p` session lists all 11 skills as `shapediver:<skill>`. API keys are read from the macOS keychain.
- [x] (M1) Does Vibe load our `mcp.json`? → Yes, from the source of Vibe 3.1.5 (`vibe/core/plugins/_native.py`, `_load_mcp_servers` reads `<plugin root>/mcp.json`); its inspection API reports the plugin valid with no diagnostics (2026-11-28). A session that starts the server is not checked yet.
- [ ] Do Vibe Desktop and the VS Code extension load plugins from `~/.vibe/plugins/`?
- [ ] Does Vibe run natively on Windows (CLI and Desktop)?
- [ ] Redirect URI for `/mcp login`.
- [ ] Does Vibe still load `mcp.json` when a server entry carries an `extensions` block (Codex's OAuth declaration, M3)?
- [ ] Is there or will there be a Vibe plugin marketplace?
- [ ] (M1) Rhino MCP's code tools: the default approval for an MCP tool such as `run_csharp` or `run_python`, whether the prompt shows the tool's arguments, whether an auto mode skips the prompt, and whether the tool's destructive hint changes any of this. Until verified, the plugin README says how to set these tools to Ask or Deny (main plan, "Code in Rhino").
- [ ] (M2) Browser for the local development loop: which browser tool the agent has here, whether it opens the deployed App Builder against `127.0.0.1` (local-network access prompt, and whether the user's one-time grant persists), whether it runs JavaScript in the page, reads the console and network log, screenshots the WebGL canvas, and clicks or drags at coordinates in it.

## 10. Sources

- [Vibe plugins](https://docs.mistral.ai/vibe/code/cli/plugins)
- [Vibe gets to work](https://mistral.ai/news/vibe-agent/) (surfaces)
- [Mistral Vibe v2.25.1 release notes](https://github.com/mistralai/mistral-vibe/releases/tag/v2.25.1)
