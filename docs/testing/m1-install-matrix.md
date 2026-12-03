# M1 manual test plan

This plan covers the manual checks for the M1 release (version `0.2.0`, see `plugin.json`). Testers run it on Windows and on Apple Silicon macOS. It adds the account checks to the M0 matrix (`m0-install-matrix.md`). Run the M0 rows again for this release, except where a row below replaces it. Automated checks live in CI; this document covers what CI cannot do.

The repository is private until the release. Testers need access to the repository to run these checks.

Record each result in the empty result cells. Write "pass" or "fail", the date, and a short note if something differs from the expected result. Notes never contain a key, a secret, a token or a ticket.

## Who runs it

- One tester per OS for the client tables. Use a different person for the exit test (section "Exit test"): that person must be new to the plugin.
- A tester who uses a real key must also run the secret scan (section "Secret scan") before the results are recorded.

## Prerequisites

1. Build the server: `npm ci`, then `npm run build:server`. The server folder is gitignored, so a fresh checkout has no server until this runs.
2. Plugin version: the `version` in `plugins/shapediver/plugin.json` (0.2.0 at the release). Record it in the results log.
3. Test key: create one with the read-only preset (or the read-only scopes listed in the dashboard text) on a test account. Never use a production key of a customer.
4. Exit test account: the demo-model account (D17, decided 2026-12-02). It has no elevated rights and a free internal team subscription; one of its models has computations in the last two weeks, so the performance report has data. The tester creates a new read-only key during the timed test and revokes it afterwards. The machine and the Claude profile have never had the plugin.
5. Record the client versions in the results log: `claude --version`, the Claude Desktop version (About), `codex --version`, the ChatGPT desktop app version, `agy --version`, `grok --version`, `vibe --version`, the Node.js version.
6. Keys in the shell: no shell that runs these checks has `SHAPEDIVER_*` set. Keys go only into a client's own dialog. Never type a key as an `export` line, on a command line, into a file in the repository or into a chat.
7. Isolated homes: where the client allows one (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), use it. Where it does not (Claude Desktop, the ChatGPT desktop app, Antigravity), record that the real profile was used, and uninstall at the end.

## Automated

- `npm run install:smoke -- --require claude,codex` runs in CI. It adds this repository as a marketplace in a temporary client home and installs the plugin. The Claude check also installs one `shapediver-local` server with dummy values through `claude plugin configure --values-stdin`, confirms it in `claude mcp list` and removes the keychain item afterwards.
- `npm run validate:clients -- --require agy,grok` checks the Antigravity and Grok layouts.

## Claude Code

Run inside a Claude Code session, not in a shell, except where a step says so. Use the Claude Code version recorded in prerequisites.

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Install | In a session: `/plugin marketplace add shapediver/agent-plugins`, then `/plugin install shapediver@shapediver`. | A dialog asks for the access key ID, the access key secret (masked) and an optional platform URL. The plugin installs after the dialog. | | Pass, 2026-11-29, Claude Code 2.1.332 in a temporary `CLAUDE_CONFIG_DIR`, marketplace from a checkout of `task/SS-10661`: the dialog asked for the key ID, the secret and the platform URL. |
| Secret storage | After the install, check `settings.json` in the Claude config folder. | The key ID is in `settings.json`. The secret is not in `settings.json` or in any other file. It sits in the OS secure storage (Keychain on macOS, Credential Manager on Windows). | | Pass, 2026-11-29: the key ID is in `settings.json` under `pluginConfigs`; the secret is in no file of the config folder. Secure storage itself not inspected. |
| Hook at session start | Start a new session, send one message, then read the hook result in the session transcript (`projects/` in the config folder). Claude Code does not show hook output on screen; it adds it to the model's context. | A line from the SessionStart hook: "ShapeDiver: connected as ..." with the account, or "not connected" when no key is set. No key or secret appears in it. | | Fail, 2026-11-29: the line went to the model only, and said "not connected (sign-in failed: ... \"[redacted]\" timed out)": the status sign-in had 3 s, and the redactor cut "request" after `/oauth/token:`. Fixed (6 s, a separate "connection not checked" line for a slow sign-in, redactor no longer matches paths). Retest pass, 2026-11-29: "connected as" the account, with the session token expiry, after 3.6 s. |
| Account check | Ask: "Check my ShapeDiver connection." | `shapediver-setup` calls `whoami` and reports the account, the scopes and where the key's expiry is shown. It does not repeat the key. | | Pass, 2026-11-29: `shapediver-setup` called `whoami`; account, plan and the eight read-only scopes reported; no key in the transcript. The sign-in with an access key through the existing OAuth client works (D7 confirmed). |
| List models | Ask: "List my ShapeDiver models." | The models of the test account are listed. No key or secret appears. | | Fail, 2026-11-29: HTTP 500 on every `models/query`. Cause: the server sent `user_id[:]`, `status[:]` and `created_at[>:]`; the Platform knows `[=]`, `[>=]` and answers an unknown operator with 500. Fixed in the server and in the platform-backend references. Retest pass, 2026-11-29: 50 models of the test account and a next page; no key, token or ticket in the result. The list came oldest first; the server now asks for newest first. |
| Change key | Run `/plugin configure shapediver@shapediver` in a session. Enter a second test key. Start a new session. Ask: "Check my ShapeDiver connection." | The dialog asks again. The new key is used: `whoami` reports the account of the second key. | | Pass, 2026-11-29: the dialog asked again; `settings.json` then held the second key ID (checked by its last 4 characters); a new session connected. After the first key was revoked, the next session still connected, so the second key is in use. |
| Setup not triggered by a tool message | In a profile with no key (for example after the key was removed), ask: "List my ShapeDiver models." | The tool answers "not connected" or an error. `shapediver-setup` is not opened by that message alone; the assistant may suggest the setup steps only when the user asks for them. | | Pass, 2026-11-29: the key ID was removed from `settings.json` by hand, because the dialog cannot clear a key (an empty field keeps the stored value, "unchanged"). The hook said "not connected"; `list_models` answered `credentials_absent` with the client timing; `shapediver-setup` was not opened, the steps were only offered. |
| Uninstall | Remove the plugin from Claude Code's plugin list. | The plugin and its tools no longer appear. Record whether the secret's entry in the secure storage is still there (an open fact). | | Pass, 2026-11-29: `/plugin uninstall`; `enabledPlugins`, `pluginConfigs` and `installed_plugins.json` are empty afterwards. The secret was in the config folder's keychain item under `pluginSecrets` before and is gone after (checked by field names only). |

## Claude Desktop

Claude Desktop uses the `.mcpb` file from the GitHub release (dashboard button 3). Use the Desktop version recorded in prerequisites.

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Download | Download `shapediver-<version>.mcpb` from the dashboard button, which links to the latest GitHub release. | The file downloads. Its name carries the release version. | | Not run: no release yet. Local builds from `task/SS-10661` (unsigned `shapediver-0.1.1.mcpb`, later one with the 2026-12-03 server). 2026-12-03 |
| Install | Open the `.mcpb` file. | Claude Desktop shows its install dialog. It asks for the access key ID and the access key secret. Only the secret is masked. | | Pass 2026-12-03. Install page with Desktop's red warning (extension gets full access, developer not verified by Anthropic), then the key dialog; only the secret masked (confirmation shows "Wert ausgeblendet"). **The extension stays switched off after install, also after the key dialog;** it has to be switched on under Settings > Customize > Connectors. Switched on before a key was saved, Desktop logs "Missing server configuration" and starts nothing. Self-signed test bundle: same page and warning, no signer shown |
| Secret storage | Check the extension's settings in Claude Desktop, and the Desktop log folder (section "Secret scan"). | The secret is not shown in clear text in the settings view and not in any log. | | Pass 2026-12-03. Settings view shows the key ID in clear text and the secret only as dots. Secret scan of the Desktop logs and Claude Code transcripts (3,229 files): no piece of the key. Encrypted at rest not yet checked (Desktop keeps no keychain item per extension; it encrypts settings with "Claude Safe Storage") |
| Account check | Ask: "Check my ShapeDiver connection." | `shapediver-setup` calls `whoami` and reports the account and scopes. | | Pass 2026-12-03. `whoami` reports the demo-model account, plan, read-only scopes and the session token's expiry as not the key's. No skill (plugin not installed). **No approval prompt**, although the tool permissions page shows "approval required" for all 13 tools |
| List models | Ask: "List my ShapeDiver models." | The models of the test account are listed. | | Pass 2026-12-03. 20 newest models with created date and status, next page offered, duplicates and the denied model named; no approval prompt. Also run with the 2026-12-03 server: `get_model_interface` without a session (3 parameters, 1 output, 1 export), two exports of `3b-exportwithattributes` without a stop, download links still working after the session closed |
| Plugin and extension together | Install the plugin through Customize > Plugins as well (marketplace `shapediver/agent-plugins`). Ask: "List my ShapeDiver models." | The ShapeDiver tools do not appear twice in the tool list. Record which server name Desktop shows for the account tools (for example `shapediver-local`) and whether skills and tools both load. | | Open: `main` holds the M0 plugin (no account tools, no act skills). Run after M1 is pushed |
| Change key | Remove the extension, then install the `.mcpb` again with the second test key (the menu for changing the key is still to verify; record what Desktop offers). | The new key is used: `whoami` reports the account of the second key. | | Pass 2026-12-03. No reinstall needed: Settings > Customize > Connectors > ShapeDiver > Konfigurieren edits the fields; a changed key works at once (invalid key replaced by a valid one) |
| Remove | Remove the extension and the plugin from Desktop. | Neither the tools nor the skills appear. Record whether the secret's entry is still in secure storage. | | Pass 2026-12-03 (extension only; plugin not installed). Deinstallieren removes the extension; Desktop's extension and extension-settings folders are empty afterwards, no keychain item left |

## Codex CLI

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Install | `codex plugin marketplace add shapediver/agent-plugins`, then `codex plugin add shapediver@shapediver`. | The command finishes without error. | | |
| Server loads | Run `codex mcp list`. | One `shapediver-local` row, enabled. | | |
| Skills work without account | Ask: "Embed my ShapeDiver model in my website." | An App Builder or viewer skill answers. | | |
| Account request, timing | Ask: "List my ShapeDiver models." | The account tools answer "not connected" on this request, and the assistant says account access comes later with a browser sign-in. It does not say this at install time. | | |
| Setup not opened | Check the transcript after the account request. | `shapediver-setup` is not loaded by the account request. (The setup step that runs right after install is a separate trigger.) | | |
| Uninstall | `codex plugin remove shapediver@shapediver`. | The plugin and its tools no longer appear. | | |

## ChatGPT desktop app

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Install | In the app, open Plugins, click **+**, choose Add marketplace, enter `shapediver/agent-plugins`. Then install ShapeDiver. | The marketplace is added and the plugin installs without error. | | |
| Server loads | Open the plugin's details, or its MCP servers list if the app shows one. | `shapediver-local` is listed and running. | | |
| Skills work without account | Ask: "Embed my ShapeDiver model in my website." | An App Builder or viewer skill answers. | | |
| Account request, timing | Ask: "List my ShapeDiver models." | "Not connected" on this request, with the note that account access comes later with a browser sign-in. | | |
| Setup not opened | Check the chat after the account request. | `shapediver-setup` is not opened. | | |
| Uninstall | Remove the plugin from the plugin list. | The plugin and its tools no longer appear. | | |

## Antigravity App

Antigravity has no key entry in M1 (D15). The account tools answer "not connected".

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Install | `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` | The command finishes without error. | | |
| Server loads | Open the Antigravity App and the plugin. | `shapediver-local` is listed (known issue K1 must be closed by D4). | | |
| Skills work without account | Ask: "Embed my ShapeDiver model in my website." | An App Builder or viewer skill answers. | | |
| Account request, timing | Ask: "List my ShapeDiver models." | "Not connected" on this request, with the note that account access comes later with a browser sign-in. No key is asked for. | | |
| Setup not opened | Check the chat after the account request. | `shapediver-setup` is not opened. | | |
| Uninstall | Remove the plugin in the App. | The plugin and its tools no longer appear. | | |

## Antigravity CLI (`agy`)

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Install | `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` | The command finishes without error. | | |
| Server loads | Start an `agy` session and list the plugin's servers. | `shapediver-local` is listed, once. | | |
| Account request, timing | Ask: "List my ShapeDiver models." | "Not connected", with the note on the browser sign-in. `shapediver-setup` is not opened. | | |
| Uninstall | Remove the plugin from the CLI. | The plugin and its tools no longer appear. | | |

## Grok Build CLI (wave 2, smoke test)

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Validate | In a checkout: `grok plugin validate plugins/shapediver` | No errors. | | Pass, 2026-12-03, Grok Build CLI 1.0.92, clean scratch `HOME`: exit 0, "Plugin manifest is valid", version 0.1.1, one skill directory. |
| Install | `grok plugin install ./plugins/shapediver --trust`, with a clean `HOME`. | The command finishes without error. | | Pass, 2026-12-03, same CLI and scratch `HOME`: "Installed 1 plugin(s) from ./plugins/shapediver: shapediver". |
| Inspect | `grok inspect --json` | One `shapediver` plugin with all skills in `plugins/shapediver/skills/`, and one `shapediver-local` server with no Claude placeholders (`${user_config.*}`). | | Pass, 2026-12-03: 13 plugin skills (`shapediver-appbuilder` to `shapediver-viewer`, the same set as the Mistral Vibe check), one `shapediver-local` server with the plugin path, and no `${...}` text anywhere in the output. The delta's count of 11 skills dates from 2026-11-28. |
| Uninstall | Remove the plugin. | The plugin, its skills and its server no longer appear. | | Pass, 2026-12-03: `grok plugin uninstall shapediver`; afterwards `grok plugin list` shows no plugin, and `grok inspect --json` shows no plugin skill and no MCP server. |

## Mistral Vibe (wave 2, smoke test)

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Load | Install the plugin from a checkout as the Vibe delta describes. | The plugin loads; its listing shows no "Not loaded" entry. | | Partly, 2026-12-03, Mistral Vibe 3.1.5: the plugin folder was copied from the working tree (after `npm run build:server`), not from a sparse checkout, into a scratch `~/.vibe/plugins/shapediver`. Vibe's plugin inspection (`vibe.core.plugins.inspection.inspect_plugin`, run with the uv tool's Python): valid, Agent Plugins 1.0 format, 13 skills as `shapediver:<skill>`, no diagnostics. The `/plugins` listing in an interactive session stays open: it needs a session with a model. |
| Skills listed | Run a headless session that lists the skills. | All skills are listed as `shapediver:<skill>`. | | Open, 2026-12-03: a headless or interactive session makes a model call, so it was not run. The inspection above lists the same names. |
| Account request | Ask: "List my ShapeDiver models." | "Not connected", with the note on the browser sign-in. | | Open, 2026-12-03: needs a model call, not run. |
| Uninstall | Remove the plugin. | The plugin and its skills no longer appear. | | Pass, 2026-12-03: the scratch folder `~/.vibe/plugins/shapediver` was removed. Not checked in a Vibe session. |

## Rhino MCP code tools (the "(M1)" open question of each client delta)

Each client has its own approval rules for Rhino MCP's code tools `run_csharp` and `run_python`. This table records them. It is observation only: the tester runs no code in Rhino.

Rules for every row:

- Read a default from the client's permission view (for example `/permissions` in Claude Code) without calling the tool.
- To see a prompt, first set both tools to Ask in the client's settings. Then trigger the tool in a Grasshopper document with no work in it, read the prompt, and choose Deny. Never Allow.
- If a client runs the tool without a prompt, stop at once, record it as a fail, and do not run further steps in that Rhino session.

| Client | Question | How to check | Result (Windows) | Result (macOS, Apple Silicon) |
| --- | --- | --- | --- | --- |
| Claude Code | Default approval for `run_csharp` and `run_python`? | Read it from the permission view, without a call. | | |
| Claude Code | Does the prompt show the arguments? | Set to Ask, trigger in the empty document, read the prompt, Deny. Record what it shows (code, file names, tool name only). | | |
| Claude Code | Does an auto mode skip the prompt? | Read the client's documentation and settings for auto mode. Do not turn on auto mode with the code tools allowed. If the rule is unclear, record "not verified". | | |
| Claude Code | Does the tool's destructive hint change the prompt? | Compare the prompt for the two tools. | | |
| Codex | Default approval, prompt content, auto mode | Same steps as above, using `default_tools_approval_mode` and the per-tool settings in the plugin README. Record which ones Codex honours. | | |
| Claude Desktop | Default approval, prompt content, auto mode | Same steps, through the Desktop tool permissions. | | |
| Other clients | Per-tool settings for MCP servers | Record "not verified" unless checked. | | |

Once verified, record each result in the open question of the matching client delta, and in the plugin README if the setting changes.

## Exit test (WP11)

Run once on Windows and once on Apple Silicon macOS, in Claude Code and in Claude Desktop, with the demo-model account (prerequisite 4). A person new to the plugin runs it, not the author.

| Step | Command or action | Expected result | Windows result | macOS result (Apple Silicon) |
| --- | --- | --- | --- | --- |
| Start | The tester opens the dashboard page (button 1 for Claude Code, button 3 for Claude Desktop). If the dashboard does not offer them yet, use the fallback: Settings > Developers, token with the read-only scopes and 90-day expiry; then the README links the `.mcpb` from the GitHub release. | The timer starts when the tester opens the dashboard page or Settings. | | |
| Install and key | Follow the client's steps until the key dialog is confirmed. | Done within the client's steps. Record each point where the tester asked for help. | | |
| List models | Ask: "List my ShapeDiver models." | The models of the seeded account are listed. Timer stops here. | | |
| Time limit | Compare the elapsed time. | Under 10 minutes. | | |
| Performance report | Ask: "Give me a performance report for <model>." (a model of the seeded account) | `shapediver-model-insights` writes a report from the computation statistics and session analytics. It uses the `tokens` scope and says so if the key lacks it. | | |
| Secret scan | Run the secret scan on the machine (section "Secret scan"). | No file contains part of the key ID or the secret. | | |

Record the elapsed time per run in the results log.

## Secret scan

After every run that used a real key, scan the files the run wrote: `npm run secret-scan -- --claude-defaults <more paths>` (`tools/evals/src/secret-scan.ts`). It reads the key ID and the secret from a hidden prompt, from two lines on stdin (`--stdin`, for a pipe from a password manager) or from macOS keychain items (`--keychain-id`, `--keychain-secret`), never from the command line or an environment variable. `--claude-defaults` adds the Claude Code transcripts and the Claude Desktop logs of this OS. It lists each file and line with a piece of the key and never prints the match. Any piece of the secret, or a key-ID piece of 12 or more characters, fails the run: revoke the key at once under Settings > Developers, create a new one, and record the file and how the key got there. Key-ID pieces of 8 to 11 characters are listed as likely chance matches (transcripts are full of hex hashes); look at the line, and record it only if it is the key. A scan of 2.5 GB takes about a minute and a half.

Paths to scan, per OS:

| Source | macOS | Windows | Notes |
| --- | --- | --- | --- |
| Claude Code session transcripts | `~/.claude/projects/` | `%USERPROFILE%\.claude\projects\` | The SessionStart hook output is part of the transcript, so it is scanned here. |
| Claude Desktop MCP logs | `~/Library/Logs/Claude/mcp*.log` | `%APPDATA%\Claude\logs\mcp*.log` | Scan after each Desktop run that used a real key. |
| Hook output | (inside the transcripts above) | (inside the transcripts above) | Not a separate file. |
| Files written by `export_computation_log` | The path the tool reports after the approval | The path the tool reports after the approval | Record the path in the results log. |
| Claude Desktop chat transcripts | Not a local file. Export the conversation, or read it in the app, then scan the export. | Same | Record which of the two was used. |

## Results log

Add one row per run. Put the key and the secret nowhere in this table.

| Date | OS | Client and version | Tester | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-11-29 | macOS 26.6 (Apple Silicon) | Claude Code 2.1.332, plugin 0.0.0 from `task/SS-10661`, Node 24.18 | Owner | Pass after fixes | Rows Install to Uninstall. Account without admin rights, two read-only keys (the first revoked during the change-key row). Found and fixed: HTTP 500 on every model list (filter operators), hook timeout and redaction of its message. Secret scan of both keys over 43,136 files (Claude Code transcripts, Desktop logs, both test config folders, the agent temp folders): no piece of either secret; the second key ID only in the agent's own backup of the test `settings.json`, deleted afterwards. |
| 2026-12-03 | macOS 27.2.1 (Apple Silicon) | Claude Desktop 18.19841.1, extension from local builds of `task/SS-10661` (0.1.1) | Owner | Pass, two rows open | Claude Desktop rows Install to Remove, demo-model account with a read-only key. Findings: the extension is off after every install and must be switched on (README and setup skill updated); "Missing server configuration" in the log when it starts without a saved key; no approval prompt for the read-only tools despite "approval required"; a self-signed bundle looks the same as an unsigned one (D11). Fixed during the run: icon colours, the credit sentence of compute and export. Open: Download (no release yet), plugin and extension together (after the M1 push), Windows. Secret scan over 3,229 files: no piece of the key. |
| 2026-12-03 | macOS 27.2.1 (Apple Silicon, arm64), Node 24.18.0 | Claude Code 2.1.333, `install:smoke` (claude part), plugin 0.1.1 from `task/SS-10758` | Agent (SS-10758, C9) | Pass (automated) | `npm run build:server` first; the first `install:smoke` run failed because the server was not built, the second passed. Exit 0: marketplace, install, configure with dummy values, `claude mcp list`, uninstall; 13 skills, SessionStart hook, `shapediver-local` connected with the key mapping. Temporary `CLAUDE_CONFIG_DIR`. |
| 2026-12-03 | macOS 27.2.1 (Apple Silicon, arm64), Node 24.18.0 | Codex CLI 0.169.0, `install:smoke` (codex part) | Agent (SS-10758, C9) | Pass (automated, install and server only) | Same run: marketplace add, plugin add, `codex mcp list` shows `shapediver-local`, 13 skills, plugin 0.1.1. Temporary `CODEX_HOME`. The Codex rows and the account steps stay with the owner (C9). |
| 2026-12-03 | macOS 27.2.1 (Apple Silicon, arm64), Node 24.18.0 | agy 1.5.17, Grok Build CLI 1.0.92; `validate:clients --require agy,grok` | Agent (SS-10758, C9) | Pass (exit 0) | Antigravity: the warnings "never loaded" for `.mcp.json` and `mcp.json` and the precedence warning are the ones the validator approves (K1, D4: the server is in `mcp_config.json`). Its server load, account request and install in the app stay with the owner. |
| 2026-12-03 | macOS 27.2.1 (Apple Silicon, arm64), Node 24.18.0 | Grok Build CLI 1.0.92, plugin 0.1.1 | Agent (SS-10758, C9) | Pass (validate, install, inspect, uninstall) | Clean scratch `HOME`, removed afterwards. The account request has no row in the Grok table; it needs a model call, so it stays open. |
| 2026-12-03 | macOS 27.2.1 (Apple Silicon, arm64), Node 24.18.0 | Mistral Vibe 3.1.5, plugin 0.1.1 | Agent (SS-10758, C9) | Partly (install by folder, load by inspection, uninstall pass; `/plugins`, skills listed and account request open) | Scratch `~/.vibe/plugins/`, removed afterwards. The open rows need a model call or an interactive session. |
| | | | | | |
| | | | | | |
