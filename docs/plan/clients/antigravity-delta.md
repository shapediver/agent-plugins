# ShapeDiver Agent Plugin — Antigravity delta

Read the [main plan](../main-plan.md) first. This document lists only what differs for Google Antigravity, in the same section order as every client document. Where it disagrees with the main plan, it wins for Antigravity only.

## 1. Status and surfaces

Wave 1. Antigravity 2.0 (I/O 2026) replaced Gemini CLI, which stopped serving consumer requests on June 18, 2026. Plugins work on every Antigravity surface, and plugins installed in the App also appear in the CLI.

| Surface | Skills | Account tools | Rhino MCP | Install path |
| --- | --- | --- | --- | --- |
| Antigravity App (desktop) | Yes | `shapediver-local` without key settings; no account access before M3 (D15); remote server (M3) | Yes, manual config (section 5) | Customizations > Marketplace (M4), or via CLI |
| Antigravity CLI (`agy`) | Yes | Same as App | Yes, manual config | `agy plugin install <GitHub URL>` |
| IDE extensions (VS Code, Visual Studio, Eclipse) and Antigravity IDE | Yes | Same as App | To verify | Plugin folder in `~/.gemini/config/plugins/` |

## 2. Package layer

Antigravity has its own manifest schema (`https://antigravity.google/schemas/v1/plugin.json`, closed) with native files `mcp_config.json`, `hooks.json`, `agents/` and `rules/`. Google is also a core maintainer of Agent Plugins, and `agy plugin install` installs Agent Plugins packages (Google's own Cloud plugin uses root `plugin.json` + `mcp.json`). The plan therefore relies on the portable core and adds one generated file only for native-only fields.

| File | Content |
| --- | --- |
| Portable core (root `plugin.json`, `mcp.json`, `skills/`) | `skills/` loads; the root `plugin.json` and `mcp.json` are ignored while `.antigravity-plugin/plugin.json` exists |
| `plugins/shapediver/mcp_config.json` (generated) | `shapediver-local` with `${PLUGIN_ROOT}`, no key settings; Antigravity loads MCP servers only from this file |
| `plugins/shapediver/.antigravity-plugin/plugin.json` (generated) | `displayName`, `logo`, `suggestedPrompts`; Antigravity's documented location for multi-provider repositories |

Rules specific to Antigravity:

- Which manifest wins when the root Agent Plugins `plugin.json` and `.antigravity-plugin/plugin.json` both exist is to verify; CI runs `agy plugin validate --strict --json` and fails on any multi-tool-repository warning it does not explicitly allow.
- MCP tools are namespaced `<plugin-name>_<server-name>`, so tools appear as `shapediver_shapediver-local_*`; skill descriptions refer to tools by function, not by prefixed name.
- No hooks, subagents or rules in the package.

## 3. Install and dashboard button

- **Before listing (M0–M3):** "Add to Antigravity" shows `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` (the subdirectory form Google's Cloud plugin uses). The App picks it up automatically.
- **After listing (M4):** ShapeDiver applies to the partner marketplace; the button shows `agy plugin install shapediver@antigravity-plugins-partners` and explains Customizations > Marketplace in the App.
- The deep link `antigravity://customizations/marketplaces` opens the Marketplace page but no specific plugin; no install deep link is documented.
- Users who already installed the Claude plugin can run `agy plugin import claude` instead.
- Checked on 2026-11-29 (agy 1.5.17 and the App): a CLI install from a local checkout shows up in the App under Customizations > Installed > Plugins, with logo, README, starter prompts and the skills as commands; removing it in the App removes it for `agy` too. The App counts skill descriptions against a 20,000-token customization budget; the 11 M0 skills use 3,918 (19.6%).

## 4. Account connection

**M1 (decided 2026-11-28, D15): no account access before M3.** Antigravity's plugin variables exist (a per-server `variables` array in `mcp_config.json`), but the docs do not say whether they are masked or stored securely, so the plugin declares no key variables. The plugin ships `mcp_config.json` with `shapediver-local` and no key settings. The server inherits the agent's environment, so the environment method still works there, but the plugin does not document it as an account path. Skills, Rhino authoring and local compute work without an account.

**M3.** A plugin that uses OAuth without required variables installs enabled and opens browser sign-in when its server connects. The redirect URI Antigravity uses must be registered on the platform (to verify).

## 5. Rhino and local workflows

- **Rhino MCP:** McNeel has no Antigravity guide; its Gemini CLI guide is outdated. Options, in order: `agy plugin import claude` after installing McNeel's Claude Code plugin; or add the router to the shared `~/.gemini/config/mcp_config.json` with the command `MCPConnect` prints.
- **ShapeDiver Grasshopper plugin:** `Yak` through `agy`'s shell after explicit approval (to verify that the App exposes a shell tool).
- **Local compute:** reachable from App, CLI and IDE through `shapediver-local`.
- **Browser for the local loop (M2):** Antigravity has its own browser agent; whether skills can use it for the loop, whether it reaches `127.0.0.1` from the deployed App Builder, and whether it runs JavaScript in the page and keeps the local-network grant are to verify.

## 6. Client-only features

- `suggestedPrompts` appear as starter chips on the plugin page.
- MCP Apps are supported, so `show_model` (M4) uses the same MCP App as Claude.
- No subagents, rules or hooks planned.

## 7. Milestone deltas

| Milestone | Antigravity-specific work | Exit |
| --- | --- | --- |
| M0 | `.antigravity-plugin/plugin.json`; `agy plugin validate` in CI; dashboard button | Installs from the GitHub URL in CLI and appears in the App on Windows and macOS; routing evals pass |
| M1 | None for account access (D15). `shapediver-local` in `mcp_config.json` without key settings | Skills and local compute work without an account; the server answers "not connected" for account tools |
| M2 | Rhino MCP setup guidance | On Windows and Apple Silicon macOS: the local loop (authoring, local compute, upload readiness), with upload and publish from M3 |
| M3 | OAuth redirect URI registered | Sign-in opens on first connect |
| M4 | Partner marketplace application; MCP App | Listed in `antigravity-plugins-partners` |

## 8. Acceptance tests

Antigravity App and CLI on Windows and Apple Silicon macOS: install from GitHub URL, App/CLI sync, `agy plugin validate --json` with exactly one MCP server and no finding except the approved ones: the precedence warning and "never loaded" for `.mcp.json` and `mcp.json` (`npm run validate:clients`), skill routing, local compute verification, Rhino MCP connection; account connection, "list my models" and upload flow (from M3).

## 9. Open questions

- [x] Precedence between root Agent Plugins `plugin.json` and `.antigravity-plugin/plugin.json`: agy 1.5.17 reads `.antigravity-plugin/plugin.json` and reports the root file as "ignored" (a warning, so `--strict` always fails on our layout; `npm run validate:clients` runs `--json` and approves only this finding). Verified 2026-11-28 on macOS.
- [x] Facts from agy 1.5.17 (CLI, macOS, 2026-11-28): installed with `brew install --cask antigravity-cli` or Google's installer; `agy plugin install <folder>` copies the plugin to `~/.gemini/config/plugins/<name>` and loads all 11 skills; only the first 24000 bytes of a SKILL.md body are loaded (now a skills-lint rule); `agy --print=<prompt> --output-format stream-json` runs headless, and a skill load shows as a finished `read_file` of its SKILL.md, which `npm run eval:antigravity` reads; the login sits in the keychain, so a temporary `HOME` loses it and the runner uses the developer's own agy (it installs the plugin for the run and uninstalls it after).
- [x] Facts from agy 1.5.20 (Windows 11 ARM64, 2026-11-30): `agy plugin install <folder>` copies the plugin to `%USERPROFILE%\.gemini\config\plugins\<name>`; the App lists it with the plugin's SVG logo; `--print` takes the prompt as its value (`--print="<prompt>"`) and refuses `--print --mode …`, which the eval runner already avoids; in print mode the agent has no question dialog and asks in text.
- [x] Does `agy plugin install` take a GitHub URL, as the install matrix and dashboard tab say? → Yes, checked on 2026-12-01 after the v0.1.0 release (agy 1.5.17, macOS, an isolated home): `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` clones the repository and installs 0.1.0 with all 11 skills to `~/.gemini/config/plugins/shapediver`. Before the release it answered "install target must be a directory", while the repository was private.
- [ ] Format and storage of configuration variables; are they masked and kept out of plain-text config?
- [x] Where Antigravity reads MCP servers → only `mcp_config.json` at the plugin root while `.antigravity-plugin/plugin.json` exists; `mcp.json` only with the `enable-agent-plugins-spec` flag on. `${PLUGIN_ROOT}` expands in `args`, `cwd` and `env`. `agy plugin install` of the generated layout lists `shapediver-local` (agy 1.5.17, temporary `HOME`, 2026-11-28). Not yet checked: the server starting in a session (needs the agy login).
- [x] Format and storage of configuration variables → a per-server `variables` array in `mcp_config.json` with `name`, `title`, `description`, `link`; the plugin stays off until the user fills them in through a setup dialog. The docs say nothing about masking or storage (2026-11-28). Decision: Antigravity gets no account access before M3 (M1 plan, D15); the server inherits the agent's environment, so method B still works there.
- [ ] Redirect URI for OAuth sign-in.
- [ ] Does the App's agent have a shell tool for `Yak`?
- [ ] Partner marketplace requirements.
- [ ] (M1) Rhino MCP's code tools: the default approval for an MCP tool such as `run_csharp` or `run_python`, whether the prompt shows the tool's arguments, whether an auto mode skips the prompt, and whether the tool's destructive hint changes any of this. Until verified, the plugin README says how to set these tools to Ask or Deny (main plan, "Code in Rhino").
- [ ] (M2) Browser for the local development loop: which browser tool the agent has here, whether it opens the deployed App Builder against `127.0.0.1` (local-network access prompt, and whether the user's one-time grant persists), whether it runs JavaScript in the page, reads the console and network log, screenshots the WebGL canvas, and clicks or drags at coordinates in it.

## 10. Sources

- [Antigravity: Plugins](https://antigravity.google/docs/plugins.md) and [Build plugins](https://antigravity.google/docs/build-plugins/)
- [Install and use Google Cloud Developer plugin in Antigravity](https://codelabs.developers.google.com/cloud-dev-plugin-agy)
- [Transitioning Gemini CLI to Antigravity CLI](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)
- [Agent Plugins package your skills, tools, and more](https://developers.googleblog.com/en/agent-plugins-package-your-skills-tools-and-more/) (Google joins as core maintainer)
