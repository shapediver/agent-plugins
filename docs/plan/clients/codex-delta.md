# ShapeDiver Agent Plugin — Codex delta

Read the [main plan](../main-plan.md) first. This document lists only what differs for OpenAI Codex and ChatGPT, in the same section order as every client document. Where it disagrees with the main plan, it wins for Codex only.

## 1. Status and surfaces

Wave 1. Codex runs inside the ChatGPT desktop app (merged on July 9, 2026), and as Codex CLI and IDE extension; Windows, macOS and Linux desktop apps are documented. Plugins are shared between ChatGPT and Codex, and the public plugin directory is one universal directory for both.

| Surface | Skills | Account tools | Rhino MCP | Install path |
| --- | --- | --- | --- | --- |
| ChatGPT desktop app (Codex) | Yes | None before M3; remote server (M3) | Yes, manual config (section 5) | Plugins > Add marketplace, or directory (M4) |
| Codex CLI and IDE extension | Yes | Same as desktop | Yes, manual config | `codex plugin marketplace add`, then `/plugins` |
| ChatGPT web and mobile (Work mode) | Yes, to verify | Remote server only (M3) | No | Directory (M4) |

## 2. Package layer

Codex reads the portable core directly: root `plugin.json`, `mcp.json` and `skills/`. No `.codex-plugin/` directory is needed; when `extensions.com.openai` exists inline, the overlay is not merged.

| File | Content |
| --- | --- |
| `plugins/shapediver/plugin.json` | `extensions.com.openai`: `interface` (`displayName` "ShapeDiver", `shortDescription`, `longDescription`, `developerName`, `category`, `capabilities`, `websiteURL`, `privacyPolicyURL`, `termsOfServiceURL`, `defaultPrompt`, `brandColor`, `composerIcon`, `logo`) and `onboardingSkill: "./skills/shapediver-setup/SKILL.md"` |
| `plugins/shapediver/mcp.json` | M3: the remote `shapediver` server carries `extensions["com.openai"].auth` = `{ "type": "oauth", "client": { "mode": "cimd" } }` (DCR stays the fallback) |
| `.agents/plugins/marketplace.json` (repo root) | Marketplace `shapediver`, `interface.displayName` "ShapeDiver", entry `shapediver` with `source.path: "./plugins/shapediver"`, `policy.installation: "AVAILABLE"`, `policy.authentication: "ON_USE"` (Codex accepts `ON_INSTALL` or `ON_USE`; the plugin has no account access in M0), `category: "Design"`. No `version`: Codex's marketplace entry has no such field, so this is the one marketplace entry without the shared version |

Rules specific to Codex:

- **No hooks.** Codex auto-discovers `hooks/hooks.json`, and plugins with lifecycle hooks are not eligible for the public directory. The main plan's rule keeps that path empty; set no `hooks` field in `extensions.com.openai`.
- **No `.app.json`** unless the submission portal requires a registered MCP server mapping (`plugin_asdk_app...`); to verify in M4.
- Codex also reads a legacy-compatible `.claude-plugin/marketplace.json`. Which marketplace file wins when both exist is to verify; the acceptance test must show exactly one ShapeDiver entry.
- Hook and server commands receive `PLUGIN_ROOT`, `PLUGIN_DATA` and the Claude-compatible `CLAUDE_PLUGIN_ROOT`.
- No Codex-specific validator is documented; CI validates against the Agent Plugins schemas and runs an install test in the ChatGPT desktop app.

## 3. Install and dashboard button

- **Before listing (M0–M3):** "Add to ChatGPT / Codex" shows `codex plugin marketplace add shapediver/agent-plugins`, or in the app Plugins > **+** > Add marketplace with source `shapediver/agent-plugins`. Once the marketplace is known, the deep link `codex://plugins/install/shapediver?marketplace=shapediver` opens the install flow; for an unknown marketplace it falls back to the Plugins page.
- **After listing (M4):** the button opens the listing at `chatgpt.com/plugins/<id>`; the user clicks the plus button.
- Workspace admins can publish the plugin to their ChatGPT workspace for selected roles.

## 4. Account connection

**M1.** No account access before M3; skills, Rhino authoring and local compute work without an account. Codex has no secure per-user prompt for a local server's environment, and the `api_key` auth type describes credentials for remote servers and is not supported by the submission portal's connection form.

**M3.**

- The remote server declares OAuth with CIMD as above; the callback URL used by OpenAI's connection flow must be registered on the platform (exact URL to verify in the developer portal).
- Public submission requires a remote HTTPS MCP endpoint; a plugin whose only server is local follows the "desktop-only plugins" submission path.
- Users can set per-tool approval in `config.toml`; the README recommends `default_tools_approval_mode = "prompt"` for the ShapeDiver server.

## 5. Rhino and local workflows

- **Rhino MCP:** McNeel documents a manual setup: run `MCPConnect` in Rhino, then add `[mcp_servers.rhino]` with `command = "rhino-mcp-router"` and `args = ["--default-version", "8"]` to `~/.codex/config.toml`. Because Codex reads legacy `.claude-plugin` marketplaces, `codex plugin marketplace add mcneel/RhinoAI` may install McNeel's plugin directly (to verify).
- **ShapeDiver Grasshopper plugin:** Codex has a shell, so `Yak install ShapeDiver` works after explicit approval, as in Claude Code.
- **Local compute:** reachable from the desktop app and CLI through `shapediver-local`.
- **Browser for the local loop (M2):** whether the ChatGPT desktop app or Codex gives the agent a browser it can drive is to verify; otherwise the user adds a browser MCP server to `~/.codex/config.toml` (main plan, M2).

## 6. Client-only features

- `onboardingSkill` runs `shapediver-setup` right after install.
- `defaultPrompt` provides starter prompts that work in the current milestone: from M0, for example, "Embed my ShapeDiver model in my website"; "Check this Grasshopper definition for upload" from M2; "List my ShapeDiver models" from M3, when Codex gets account access.
- `show_model` (M4): ChatGPT renders UI for MCP tools; whether it accepts the same MCP App as Claude and Antigravity is to verify.
- No hooks, no subagents.

## 7. Milestone deltas

| Milestone | Codex-specific work | Exit |
| --- | --- | --- |
| M0 | `extensions.com.openai` block; `.agents/plugins/marketplace.json`; dashboard button | Installs via marketplace in the ChatGPT desktop app and Codex CLI on Windows and macOS; routing evals pass |
| M1 | Onboarding skill explains that account access arrives with M3 | Skills and local compute work without an account; account tools report "not connected" and say when access arrives |
| M2 | Rhino MCP setup guidance | Local loop (authoring, local compute, upload readiness) on Windows and Apple Silicon macOS; upload and publish from M3 |
| M3 | OAuth declaration in `mcp.json`; callback URL registered | ChatGPT desktop and web users connect through sign-in |
| M4 | Submission to the universal plugin directory (privacy policy, terms, MCP review requirements) | Listing approved; button points to it |

## 8. Acceptance tests

ChatGPT desktop app on Windows and Apple Silicon macOS, plus Codex CLI: marketplace add, install, one ShapeDiver entry only, onboarding skill, skill routing, "not connected" message before M3, local compute verification, Rhino MCP connection; from M3: account connection, "list my models", upload flow. Schema validation of `plugin.json` and `mcp.json` in CI.

## 9. Open questions

- [x] Which marketplace file does Codex use when both `.agents/plugins/marketplace.json` and `.claude-plugin/marketplace.json` exist? → Codex CLI 0.169.0, checked 2026-11-26 with an isolated `CODEX_HOME`: `codex plugin marketplace add <local checkout>` reads `.agents/plugins/marketplace.json`, `codex plugin list` shows exactly one `shapediver@shapediver` entry, and `codex plugin add` installs it. ChatGPT desktop app on macOS and Windows, checked 2026-12-01 (install matrix): one entry, installs and routes.
- [x] Can the Codex routing evals run without a ChatGPT or OpenAI login? → Yes. Codex CLI 0.169.0, checked 2026-11-27: with an isolated `CODEX_HOME` whose `config.toml` sets an OpenRouter model provider (`wire_api = "responses"`, model `openai/gpt-6.1-sol`, key from `OPENROUTER_API_KEY`), `codex exec --json` runs, reads skills with `cat <path>/SKILL.md` and reports token usage. `npm run eval:codex -- --provider openrouter` does this; the recorded run is a test fixture.
- [x] Does the ChatGPT desktop app install plugins on the Free plan? → Yes, macOS, 2026-12-01. Plugins > Add > Add plugin marketplace takes a GitHub repo, a Git URL or a local folder, plus a Git ref and sparse paths, so a branch can be tested before the release (unlike claude.ai, which reads only the default branch). The plugin page shows the logo, "By ShapeDiver", version, category Design, the starter prompts and the 11 skills; skill names are derived from the folder names ("Shapediver Appbuilder Iframe"). On Free the app's default model was not available ("This model isn't available"); the run went on after "Continue". Windows 11 ARM64, same day: the same, and the app read skill files from the plugin cache with PowerShell `Get-Content`. After the v0.1.0 release (macOS, same day), Add marketplace with an empty Git ref reads `main` and offers 0.1.0 with the logo and 11 skills; `codex plugin marketplace add shapediver/agent-plugins` and `codex plugin add shapediver@shapediver` install 0.1.0 with 11 skills (codex-cli 0.169.0, an isolated `CODEX_HOME`).
- [ ] Can a skill set its display name in the ChatGPT desktop app, so it shows "ShapeDiver" instead of "Shapediver"? Cosmetic; after the release.
- [x] (M1) Which MCP file Codex loads → the portable `mcp.json`, with `${PLUGIN_ROOT}` expanded (and `PLUGIN_ROOT`, `PLUGIN_DATA` set in the server's environment); `codex mcp list` shows one `shapediver-local` and no key variables (Codex CLI 0.169.0, isolated `CODEX_HOME`, 2026-11-28).
- [ ] Exact OAuth callback URL, and whether CIMD works with the platform's authorization server.
- [ ] Does ChatGPT render the same MCP App as Claude for `show_model`?
- [ ] Does `codex plugin marketplace add mcneel/RhinoAI` work?
- [ ] Which `category` value fits ShapeDiver?
- [ ] (M1) Rhino MCP's code tools: the default approval for an MCP tool such as `run_csharp` or `run_python`, whether the prompt shows the tool's arguments, whether an auto mode skips the prompt, and whether the tool's destructive hint changes any of this. Until verified, the plugin README says how to set these tools to Ask or Deny (main plan, "Code in Rhino").
- [ ] (M2) Browser for the local development loop: which browser tool the agent has here, whether it opens the deployed App Builder against `127.0.0.1` (local-network access prompt, and whether the user's one-time grant persists), whether it runs JavaScript in the page, reads the console and network log, screenshots the WebGL canvas, and clicks or drags at coordinates in it.

## 10. Sources

- [Package your plugin](https://developers.openai.com/codex/plugins/build?install-scope=global) (portable layout, `extensions.com.openai`, marketplaces, auth, hooks)
- [Codex app commands and deep links](https://developers.openai.com/codex/app/commands)
- [Codex plugins](https://developers.openai.com/codex/plugins)
- [OpenAI Codex (Wikipedia)](https://en.wikipedia.org/wiki/OpenAI_Codex): ChatGPT desktop app merge
- McNeel's Codex setup guide in [mcneel/RhinoAI](https://github.com/mcneel/RhinoAI) (`docs/content/docs/getting-started/codex.md`)
