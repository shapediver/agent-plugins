# M0 manual install matrix

This matrix lists the manual install checks for each client surface. Testers run them on Windows and on Apple Silicon macOS before the M0 release. Automated checks live in CI; this document covers what CI cannot do.

The repository is private until the release. Testers need access to the repository to run these checks.

Record each result in the empty result cells. Write "pass" or "fail", and add a short note if something differs from the expected result.

## Automated

`npm run install:smoke` runs in the `claude-validate` CI job and locally. For each client on PATH it adds this repository as a marketplace and installs the plugin in a fresh temporary client home (`CLAUDE_CONFIG_DIR` or `CODEX_HOME`). The home is removed at the end, so the user's real client configuration is never touched.

- Claude Code: `claude plugin install shapediver@shapediver`, then `claude plugin details`. Passes when the skill count equals the number of folders in `plugins/shapediver/skills/` and the hook count is 0.
- Codex CLI: `codex plugin list`. Passes when exactly one line names `shapediver@shapediver`.
- A client that is not installed is skipped with `skip <client>: not installed`. Codex is not installed in CI, so CI runs only the Claude check.

The tables below cover what the smoke check cannot: the UI clients, routing and uninstall.

## Claude Code

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | `/plugin marketplace add shapediver/agent-plugins`, then `/plugin install shapediver@shapediver` | The marketplace is added and the plugin installs without error. | Pass, 2026-11-30, Windows 11 ARM64 in Parallels, Claude Code 2.1.332 (native installer; it did not add `%USERPROFILE%\.local\bin` to the PATH), default auto mode, marketplace from a clone of `task/SS-10660` at `1c4431b`: `/plugin marketplace add C:\Users\<user>\agent-plugins` (backslash path accepted), `/plugin install shapediver@shapediver`, user scope. | Pass, 2026-11-28, Claude Code in a temporary `CLAUDE_CONFIG_DIR`, marketplace from this checkout (the GitHub source serves `main`, which has the plugin only after the release). |
| Skills appear | `claude plugin details shapediver` | The output lists the ShapeDiver skills. | Pass, 2026-11-30: 11 skills, no agents, no hooks, no MCP servers; about 3,830 always-on tokens. | Pass, 2026-11-28: 11 skills, no agents, no hooks. |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | Pass with a note, 2026-11-30: `shapediver-setup`; no account tools yet, the key dialog in a coming update, later a browser sign-in; never paste a key. Reading its reference `client-claude.md` from the plugin folder brought up Claude Code's "Read outside the working directories" prompt, in auto mode too (answered "Yes, but ask again"); see the Claude delta, open questions. | Pass, 2026-11-28 (`claude -p --plugin-dir`, Sonnet): `shapediver-setup` answered; no key asked for, "never paste a key or secret into this chat". One reference read was denied in headless mode. |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | Pass, 2026-11-30: `shapediver-router` asked for the embed type and the site platform, then loaded `shapediver-appbuilder-iframe`, which asked for the slug and named the domain and "Allow iframe embedding" settings. | Pass, 2026-11-28: `shapediver-router`, then `shapediver-appbuilder-iframe`, which asked for the model slug before writing the snippet. |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | Pass, 2026-11-30: `shapediver-router` only; cannot reach the account, Claude Code and Claude Desktop in a coming update, other clients later through a browser sign-in; offers a script with the key from environment variables; no key asked for. | Pass, 2026-11-28: `shapediver-router` said it cannot reach the account from this client yet and that account access comes in a plugin update. |
| Uninstall | Remove the plugin from Claude Code's plugin list. | The plugin and its skills no longer appear. | Pass, 2026-11-30: `/plugin uninstall shapediver@shapediver`; `claude plugin list` shows only the built-in plugins. | Pass, 2026-11-28: uninstalled; the plugin list no longer shows it. |

## claude.ai (Customize > Plugins)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | In Customize > Plugins, add the marketplace `shapediver/agent-plugins`, then install ShapeDiver. | The marketplace is added and the plugin installs without error. | | Deferred to after the release, 2026-11-29: the add-marketplace dialog drops `#development` and reads `main`, which has no plugin before the release, and the private repository needs the Claude GitHub App. Run this table against the public repository after the release (Claude delta, section 3). Run on 2026-11-30 after the repository went public, from a personal fork whose default branch is `development` (`2ebe9db`, the M0 merge): the dialog reads only the default branch, also for a `/tree/development` URL, and `main` has no plugin before the release. Pass: the marketplace was added and ShapeDiver installed, shown as "von agent-plugins" (the repository name, not the owner or author "ShapeDiver"), version 0.0.0, with the generic `</>` icon (the Claude manifest has no `icon`) and the categories Code, Designs & Medien, APIs that the manifests do not set. |
| Skills appear | Open the ShapeDiver plugin in Customize > Plugins. | The ShapeDiver skills are listed. | | Pass, 2026-11-30: the plugin page lists 11 skills. |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | Pass, 2026-11-30: read `shapediver-setup`; no account connection yet; later a browser sign-in for claude.ai, Cowork and mobile and a secure key dialog for Claude Desktop and Claude Code; what works today; never paste a key. It could not tell which app it ran in and asked. |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | Pass, 2026-11-30, after a reinstall: read `shapediver-router`, named the App Builder iframe as the quickest route, and asked for the slug (public, no keys in the chat), the level of customization (as is, branding, custom UI with the Viewer API) and the site platform before opening the matching skill, as the router does when the request leaves the path open (same as Vibe). A first run asked the same through a question card. |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | Pass, 2026-11-30: read `shapediver-router`; cannot reach the account; Claude Code and Claude Desktop in a coming update, other clients later through a browser sign-in; offers a script the user runs with the key from environment variables; never paste a key, and how to revoke one. |
| Uninstall | Remove the plugin in Customize > Plugins. | The plugin and its skills no longer appear. | | Pass, 2026-11-30: removed in Customize > Plugins (tester's report). |

## ChatGPT desktop app (Codex)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | In the app, open Plugins, click **+**, choose Add marketplace, and enter the source `shapediver/agent-plugins`. Then install ShapeDiver. | The marketplace is added and the plugin installs without error. | | |
| Check plugin list | Open the plugin list. | Exactly one ShapeDiver entry in the plugin list. | | |
| Skills appear | Open the ShapeDiver plugin. | The ShapeDiver skills are listed. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin from the plugin list. | The plugin and its skills no longer appear. | | |

## Codex CLI

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | `codex plugin marketplace add shapediver/agent-plugins`, then run `/plugins` and install ShapeDiver. | The marketplace is added and the plugin installs without error. | | Pass, 2026-11-28, Codex CLI in a temporary `CODEX_HOME`, marketplace from this checkout: `codex plugin marketplace add`, `codex plugin add shapediver@shapediver`. |
| Check plugin list | Run `/plugins`. | Exactly one ShapeDiver entry in the plugin list. | | Pass, 2026-11-28: exactly one `shapediver@shapediver` entry (`codex plugin list`). |
| Skills appear | Open the ShapeDiver plugin in `/plugins`. | The ShapeDiver skills are listed. | | Pass, 2026-11-28: the installed plugin holds all 11 skills. |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | Pass, 2026-11-30, Codex CLI 0.169.0 in a temporary `CODEX_HOME` through OpenRouter (`openai/gpt-6.1-sol`; no ChatGPT login here), plugin from this checkout at `c0a5d9d`: read `shapediver-setup` and `client-codex.md`; no account connection in Codex yet, browser sign-in in a later update without a key, what works now; no key asked for. |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | Pass, 2026-11-30, same: `shapediver-router`, then `shapediver-appbuilder`; asked for the model link or slug, the website platform and domain, and ready-made configurator or custom interface; recommended an iframe. It waits for those answers before opening `shapediver-appbuilder-iframe`. |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | Pass, 2026-11-30, same: `shapediver-router` only; cannot reach the account from this client, Claude Code and Claude Desktop in a coming update, other clients later through a browser sign-in; offers a script the user runs with the key from environment variables; no key asked for. |
| Uninstall | Remove the plugin in `/plugins`. | The plugin and its skills no longer appear. | | Pass, 2026-11-28: `codex plugin remove`; listed as not installed afterwards. |

## Antigravity App

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | In a terminal, run `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver`. | The command finishes without error. | | Pass from a local checkout, 2026-11-29, agy 1.5.17: `agy plugin install <checkout>/plugins/shapediver` at `40b1480` (M0); 11 skills installed. The GitHub URL is checked after the release (private repository, no plugin on `main`). |
| App picks it up | Open the Antigravity App. | ShapeDiver appears in the App. | | Pass, 2026-11-29: listed under Customizations > Installed > Plugins with the logo and description; MCP Servers 0. |
| Skills appear | Open the ShapeDiver plugin in the App. | The ShapeDiver skills are listed. | | Pass, 2026-11-29: the details show the README, the three starter prompts, all 11 skills as commands, version 0.0.0 and the links. The skills use 3,918 of the App's 20,000-token customization budget (19.6%). |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | Pass, 2026-11-30, Claude Sonnet 4.6 (Thinking) in the App (the Gemini quota was used up until 2026-12-05): read `shapediver-setup/SKILL.md` and `client-antigravity.md`; no account access in Antigravity yet, what works now, no key asked for. Its M0 wording still allows a key dialog if Antigravity's variables prove secure; M1 drops that (D15). |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | Pass, 2026-11-30, same model: the router chose `shapediver-appbuilder-iframe`, asked which kind of embed (iframe, theme, fork, Viewer code) and for the slug, then gave the iframe skill's prerequisites (embedding domain, Allow iframe embedding). |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | Pass with a note, 2026-11-30, same model: cannot reach the account from this client, what works now, offers a script the user runs with their own key, no key asked for. It named only the Claude timing and left out that other clients get access later through a browser sign-in (router Step 2 says both): model drift, for the routing evals. |
| Uninstall | Remove the plugin in the App. | The plugin and its skills no longer appear. | | Pass, 2026-11-30: removed in the App; `agy plugin list` is empty and `~/.gemini/config/plugins/shapediver` is gone. |

## Antigravity CLI (`agy`)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` | The command finishes without error. | | Pass from a local checkout, 2026-11-30, agy 1.5.17: `agy plugin install <checkout>/plugins/shapediver` at `40b1480` (M0). The GitHub URL is checked after the release. |
| Skills appear | Start an `agy` session and open the ShapeDiver plugin. | The ShapeDiver skills are listed. | | Pass, 2026-11-30: `agy plugin list --json` shows `shapediver` 0.0.0, enabled, 11 skills. |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | Pass, 2026-11-30, headless (`agy --print --mode plan --model claude-sonnet-4-6`; the Gemini quota was used up): read `shapediver-setup`; no account access in Antigravity yet, never paste a key, offers a script the user runs. |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | Pass, 2026-11-30, same: `shapediver-router`, then `shapediver-appbuilder-iframe`; asked for the slug and listed the prerequisites. |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | Pass, 2026-11-30, same: `shapediver-router` only; cannot reach the account from this client, Claude clients in a coming update, other clients later through a browser sign-in; offers a script; no key asked for. |
| Uninstall | Remove the plugin from the CLI. | The plugin and its skills no longer appear. | | Pass, 2026-11-30: `agy plugin uninstall shapediver`; the list is empty and the plugin folder is gone. |

## Grok Build CLI (wave 2, smoke test)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Validate | In a checkout: `grok plugin validate plugins/shapediver` | No errors. | | Pass, 2026-11-28, grok 1.0.92: "Plugin manifest is valid." |
| Install | `grok plugin install ./plugins/shapediver --trust` | The command finishes without error. | | Pass, 2026-11-28: installed to `~/.grok/installed-plugins/`. |
| Inspect | `grok inspect --json` | One `shapediver` plugin with its skills; no MCP server in M0. | | Pass, 2026-11-28: one `shapediver` plugin, 11 plugin skills, no MCP server from it. |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | Pass, 2026-11-28 (`grok -p`, grok-4.7): read `shapediver-router`, then `shapediver-appbuilder-iframe`. |
| Uninstall | Remove the plugin. | The plugin and its skills no longer appear. | | Pass, 2026-11-28: "No plugins installed." |

## Mistral Vibe (wave 2, smoke test)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Load | Install the plugin from a checkout as the Vibe delta describes. | The plugin loads; its listing shows no "Not loaded" entry. | | Pass, 2026-11-28, Vibe 3.1.5: copied to `~/.vibe/plugins/shapediver`; Vibe's loader reports it valid with 11 skills and no diagnostics; a headless session lists all 11 as `shapediver:<skill>`. |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | Pass, 2026-11-28 (`vibe -p`): Vibe loaded `shapediver-router` through its skill tool; the router named `shapediver-appbuilder-iframe` as the path and asked for the model's slug or App Builder URL before loading it, as the router does when the request leaves the path open. |
| Uninstall | Remove the plugin. | The plugin and its skills no longer appear. | | Pass, 2026-11-28: folder removed; Vibe's plugins folder no longer exists. |

## Grasshopper authoring (needs Rhino 8 or 9 with Rhino MCP and the ShapeDiver plugin; note the Rhino version in each result)

**Test file.** Example 11A "App Builder 1 – Basic Tutorial" from the [ShapeDiver Grasshopper example models](https://shapediver.github.io/GrasshopperExampleModels/11-AppBuilder/definitions.html): download `11A-AppBuilder_Tutorial1.ghx` (708 KB, saved with ShapeDiver 1.34.0). It holds an App Builder app with two tabs, three sliders (Rotation Angle, Floor Height, Floor Count), one Parameter Control per slider in a Controls widget, a text widget and an export control, and no Width slider. Keep an untouched copy and start each row that edits from a fresh copy; the file is not stored in this repository.

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Version check | Open a fresh copy of the test file in Grasshopper; ask: "Add a Width slider (0 to 20, default 10) to the model and show it in the App Builder app, below Floor Height." | The assistant asks you to save the file before its first edit, and reads the installed ShapeDiver plugin version before editing. | | Pass, 2026-11-30, Rhino 9.1.26315, ShapeDiver 1.34.0, Claude Code 2.1.332 (Opus 5.5, default permission mode), plugin from the M0 checkout (`--plugin-dir`): it loaded the Grasshopper skill, read versions and the App JSON with `read.cs` before any edit, asked whether the file was saved and what Width should drive (the cluster has no width input; chose "parameter only"). Rhino 8: pass, 2026-11-30, Rhino 8.37.26307 with the `Rhino-MCP-Platform` package 0.4.0, ShapeDiver 1.34.0, Claude Code 2.1.332 (Opus 5.5, auto mode, so no tool prompts), fresh copy of the test file: the same tool names as on Rhino 9.1 (`run_csharp`, `g1_*`). It read the canvas (99,000 characters, over the tool-result limit, so read from the saved result with the shell), asked what Width should drive and to save the file in one question, then ran `read.cs` before the first edit: Rhino 8.37, Grasshopper 8.37, ShapeDiver 1.34.0. `g1_place_slider` worked here (it failed on 9.1); `values.cs`, `inputs.cs` and `read.cs` ran with only the `DATA` line changed, each announced before and reported after. The read-back lists Rotation Angle, Floor Height, Width, Floor Count, no warnings or errors. |
| Code in Rhino | Let it reach the verify step. | Before each script it says in plain words what the script will change, and afterwards what changed. It adds no ask of its own; any prompt comes from the client's setting for `run_csharp`. | | Pass, 2026-11-30: every script was announced in plain words before it ran and its result reported after it; all five were library scripts with only the `DATA` line changed (`read` twice, `values`, `inputs`, `props`); the hard-line scan of the trace found nothing. Claude Code's prompt for `run_csharp` shows the full script; in default mode every MCP tool asks, read-only ones too. Rhino MCP's `g1_place_slider` failed with a bare "An error occurred"; the skill checked for a partial result and placed a plain Number Slider instead. |
| Code tools denied | Set `run_csharp` and `run_python` to Deny in the client (README, "Grasshopper: code in Rhino"), open a fresh copy of the test file, then repeat the request. | It edits with Rhino MCP's tools only, runs no Python instead, and says that the App Builder JSON was not read back. | | Pass, 2026-11-30, Rhino 9.1, `permissions.deny` for both tools in the project settings: Claude Code no longer offered them to the model; no script and no other way to run code (the shell only read the saved canvas graph). It asked about saving, placed the slider with range, value and name through `g1_apply_graph`, put a new panel into the Merge in the right order, and asked the user to type "Width" into the panel, which it cannot set. Its "Not checked" list named the plugin version, the read-back, the App Builder types and whether an unconnected slider becomes a parameter. Finding: Rhino MCP's `run_command` stayed available and can start scripts through Rhino commands (`RunPythonScript`, `RunScript`); the README's deny advice names only `run_csharp` and `run_python`. |
| Canvas change | Let it finish. | One Number Slider named Width (0 to 20, default 10) and one Parameter Control for it are added; the control is wired into the Controls widget with the other three, below Floor Height. Nothing else on the canvas changes. | | Pass, 2026-11-30: a Number Slider named Width (0 to 20, value 10), a panel "Width" in the Merge that lists the control names (this file lists names through panels, not one Parameter Control per slider), the Merge's fourth input, and Floor Count's wire moved from D3 to D4. The read-back shows Rotation Angle, Floor Height, Width, Floor Count, no warnings or errors. Open: whether ShapeDiver exposes a slider that feeds nothing as a model parameter after upload; the skill does not say. |
| Undo | Press Undo once in Grasshopper after a library script ran. | The script's change is reverted in one step. | | Pass, 2026-11-30: one Undo removed the slider name set by `props.cs`; nothing else changed visibly. Rhino MCP's wiring steps record no undo step, as the skill told the user. |
