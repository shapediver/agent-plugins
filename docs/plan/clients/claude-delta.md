# ShapeDiver Agent Plugin — Claude delta

Read the [main plan](../main-plan.md) first. This document lists only what differs for Claude, in the same section order as every client document. Where it disagrees with the main plan, it wins for Claude only.

## 1. Status and surfaces

Wave 1, and the first client to ship. One plugin installs on four surfaces, and each loads a different subset. A plugin installed on a claude.ai account also syncs to Claude Code at the next session start.

| Surface | Skills | Account tools | Rhino MCP | Install path |
| --- | --- | --- | --- | --- |
| Claude Code (terminal, IDE, Desktop Code tab) | Yes | `shapediver-local` with key from `userConfig` (M1); remote connector (M3) | Yes, via the `rhino-mcp@McNeel` dependency | `/plugin marketplace add` + `/plugin install`, or account sync |
| Claude Desktop chat | Yes | `.mcpb` extension (M1); remote connector (M3) | Yes, via McNeel's `connector.mcpb` | Double-click `.mcpb`; plugin via Customize > Plugins |
| Cowork | Yes, plus hooks | Remote connector (M3). Local servers load only in sessions on the user's computer, and Cowork does not prompt for `userConfig` | To verify | Customize > Plugins |
| claude.ai web and mobile | Yes | Remote connector with OAuth only (M3) | No | Customize > Plugins |

## 2. Package layer

Claude Code does not implement Agent Plugins. It ignores the root `plugin.json` and `mcp.json`, so the generator writes a Claude layer next to them.

| File | Generated from | Content |
| --- | --- | --- |
| `plugins/shapediver/.claude-plugin/plugin.json` | Root `plugin.json` + `tools/build/overrides/claude.json` | `name`, `displayName`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `userConfig` (M1), `dependencies` on `rhino-mcp@McNeel` (to verify), `hooks: "./client-hooks/claude/hooks.json"` |
| `plugins/shapediver/.mcp.json` | Root `mcp.json` | Claude format (no `$schema`); paths use `${CLAUDE_PLUGIN_ROOT}`; no key settings, because Grok Build reads this file too |
| `mcpServers` in `.claude-plugin/plugin.json` | Root `mcp.json` | The same servers; M1–M2 `env` maps `${user_config.*}` to the server's variables. Claude Code starts this entry, not the `.mcp.json` entry of the same name (checked 2026-11-28). From M3 the mapping is dropped and account tools come from the connector |
| `plugins/shapediver/client-hooks/claude/hooks.json` | Hand-written | SessionStart status hook (section 6) |
| `.claude-plugin/marketplace.json` (repo root) | Root `plugin.json` | Marketplace `shapediver`, one entry pointing at `./plugins/shapediver` |

Rules specific to Claude:

- Only `plugin.json` goes inside `.claude-plugin/`; components stay at the plugin root.
- No top-level `bin/` directory anywhere in the plugin; claude.ai and Cowork refuse to install plugins that have one.
- Claude Code does not expand `${PLUGIN_ROOT}` (tracked in anthropics/claude-code#93250), so the generated `.mcp.json` uses `${CLAUDE_PLUGIN_ROOT}`.
- Grok Build also reads `.mcp.json` ([Grok Build delta](grok-build-delta.md)), so `.mcp.json` carries no `${user_config.*}`; the key mapping lives only in the Claude manifest.
- Validate with `claude plugin validate --strict`.

## 3. Install and dashboard button

Buttons on the dashboard's "Use ShapeDiver with Claude" tab, in the order they become possible:

1. **Add to Claude Code** (M0): copy-to-clipboard of `/plugin marketplace add shapediver/agent-plugins` and `/plugin install shapediver@shapediver`. Two pastes, not one click.
2. **Add to claude.ai** (M0): link to Customize > Plugins with the marketplace repo to add. After directory approval (M4), the button opens the directory listing.
3. **Download for Claude Desktop** (M1): a `.mcpb` (SHA-256 sums and a build attestation; no certificate signature until Claude Desktop can verify one, [M1 plan](../m1-implementation.md) D11) that opens Desktop's install dialog and asks for the access key.
4. **Connect ShapeDiver** (M3): prefilled custom-connector link `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=ShapeDiver&connectorUrl=<encoded URL>`. After directory approval it becomes `claude.ai/directory/connectors/<slug>`.

No documented deep link installs a plugin in one click on claude.ai; ask Anthropic's directory team during M4.

Checked on 2026-11-29 (claude.ai, Team plan, German UI):

- **Personal: Customize > Plugins > add marketplace** takes a GitHub `owner/repo` or a Git URL, with an optional auto-sync. It drops a `#ref` from the URL and reads the default branch, so it can only offer what is on `main`. A private repository needs the Claude GitHub App on it.
- **Organization: Admin settings > Plugins & Skills > Marketplaces > sync from GitHub** lists only private and internal repositories; a public one must be forked into a private repository first. Anything added there is offered to the whole organization.
- So button 2 works only after the release, when `main` holds the plugin and the repository is public, and organizations that want it centrally fork it.

Checked on 2026-11-30 (repository public, installed from a personal fork whose default branch is `development`):

- A `/tree/<branch>` URL is dropped like `#ref`; only the default branch is read. Testing before the release needs a fork with `development` as its default branch.
- The installed plugin shows as "by agent-plugins", the repository name, although the marketplace `owner.name` and the plugin `author.name` are "ShapeDiver"; the docs do not say which field claude.ai uses.
- It shows the categories Code, Design & Media and APIs, which no manifest sets; the marketplace entry's `category` and `tags` and the plugin's `keywords` are documented, their mapping to these labels is not.
- It shows a generic icon. `plugin.json` has a documented `icon` field for Anthropic's directory listing, but claude.ai does not use it: on sync it warns "unrecognized key in plugin.json: 'icon' (stripped)", for an SVG and a PNG alike. The logo stays with the directory listing (M4).
- The marketplace entry's `category` does count: with `"category": "design"` the plugin shows the one label "Design" instead of the three it picks itself, and its generic icon changes from a code sign to an image sign. `tags` show nowhere. The generator writes the same category as for Codex into the Claude marketplace entry.

Checked on 2026-12-01 after the v0.1.0 release (claude.ai, German UI), installed from `shapediver/agent-plugins` (`main`): 0.1.0 with 11 skills, "by agent-plugins", the generic picture icon of the category Design, and build routing through the router. Discover > New plugins listed ShapeDiver with "Try" and the source "agent-plugins", probably because this account added the marketplace; to check from another account. The Content tab shows every file of the plugin, so build-only files stay out of `plugins/shapediver/` (the placeholder list moved to `tools/build/`).

## 4. Account connection

**M1, Claude Code.** `userConfig` declares `access_key_id`, `access_key_secret` (`sensitive: true`, stored in OS secure storage, not `settings.json`) and optional `platform_url`. The Claude manifest's inline `mcpServers` maps them to `SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET` and `SHAPEDIVER_PLATFORM_URL`. The dialog appears on `/plugin install` inside a session, not on `claude plugin install` in a shell. Later changes: `/plugin configure shapediver@shapediver` inside a session, or `claude plugin configure shapediver@shapediver --values-stdin` in a shell (a JSON object on stdin, so the key is never on a command line). Checked 2026-11-28 with Claude Code 2.1.285 and dummy values: the secret went to the keychain, the key ID to `settings.json`, and the server received both.

Verified on 2026-11-29 (Claude Code 2.1.332, macOS, live key): the key ID sits in `settings.json` under `pluginConfigs`; the secret sits under `pluginSecrets` in the keychain item of the config folder (`Claude Code-credentials`, with a hash suffix for a `CLAUDE_CONFIG_DIR`). A changed key works from the next session. The dialog cannot clear a value: an empty field keeps the stored one ("unchanged"). Uninstalling removes the key ID and the secret. For a marketplace added from a local folder, Claude Code reads the plugin from that folder: `claude plugin update` reports nothing to update, and changes apply at the next session start.

**M1, Claude Desktop chat.** The same server packaged as `.mcpb`. `user_config` holds the key ID and the secret; only the secret is marked sensitive.

Verified on 2026-12-03 (Claude Desktop 18.19841.1, macOS, live read-only key, unsigned local build): the install page warns that the extension gets full access and its developer is not verified by Anthropic (a self-signed bundle shows the same); the key dialog follows, with only the secret masked. Desktop leaves the new extension switched off, also after the key dialog: Settings > Customize > Connectors > ShapeDiver switches it on and, under Konfigurieren, changes the key, which takes effect at once. Switched on without a saved key, Desktop logs "Missing server configuration" and starts nothing. Uninstalling empties Desktop's extension and extension-settings folders; there is no keychain item per extension (settings are encrypted with Desktop's own "Claude Safe Storage" key). The tool permissions page groups 12 read-only tools and `export_computation_log` ("Schreib-/Lösch-Tools"), all set to "approval required", yet `whoami`, `list_models`, `get_model_interface` and `export` ran without a prompt (auto mode, see open questions).

Windows, 2026-12-03 (Microsoft Store version on Windows 11): double-clicking the `.mcpb` does not open it in Claude (no file association); Settings > Desktop app > Extensions > Install extension does. The rest matches macOS: same warning, key dialog, extension off after install. Logs are under `%LOCALAPPDATA%\Claude\logs`; no Credential Manager entry.

**Cowork and claude.ai web.** No per-user key prompt; header-based keys are an org-owner beta only. Account tools arrive with M3.

**M3 OAuth specifics.**

- Redirect URIs: `https://claude.ai/api/mcp/auth_callback`, plus loopback `http://localhost/callback` and `http://127.0.0.1/callback` on any port for Claude Code.
- Client registration: Client ID Metadata Document (preferred), Dynamic Client Registration, or Anthropic-held client credentials entered in the developer portal.
- Token responses within 10 seconds; refresh rotation with `invalid_grant` errors.

## 5. Rhino and local workflows

- **Claude Code:** `plugin.json` depends on McNeel's `rhino-mcp` plugin (marketplace in `mcneel/RhinoAI`). Its Node launcher finds the version-specific router, and it brings `/launch-rhino` and `/install-mcp`. If cross-marketplace dependencies are not supported, `shapediver-setup` installs it instead.
- **Claude Desktop chat:** McNeel's `connector.mcpb`.
- **Cowork:** Rhino MCP reach to verify.
- **ShapeDiver Grasshopper plugin:** `Yak install ShapeDiver` only in Claude Code, after explicit approval.
- **Local compute:** reachable from Claude Code and Claude Desktop through `shapediver-local`.
- **Browser for the local loop (M2):** the Claude desktop app's Code tab has a built-in browser pane, and Claude in Chrome works with Claude Code in the terminal and the desktop app; both run JavaScript in the page, read the console and network log, and take screenshots. Which one the skills prefer, whether either reaches `127.0.0.1` from the deployed App Builder, and how the local-network grant persists are to verify. Claude Desktop chat and Cowork: to verify.
- McNeel's `grasshopper-reviewer` agent names tools the server does not expose (`describe_component` instead of `g1_describe_component`); until McNeel fixes it, the upload-readiness step does not delegate to it.

## 6. Client-only features

- **SessionStart hook** (Claude Code, Cowork): read-only. In M1 it prints the connection status, the account and the key's expiry when the platform gives it (D10, D12). Rhino, `Yak` and ShapeDiver plugin versions move to M2, where `shapediver-rhino-setup` reads them. Claude Code adds the hook's output to the model's context and the transcript, not to the screen (verified 2026-11-29). Lives at `client-hooks/claude/hooks.json`, never at `hooks/hooks.json`, because Codex and Grok Build auto-load that path and Codex refuses public plugins with hooks.
- **MCP App** `show_model` (M4) renders in claude.ai and Claude Desktop.
- **Organizations** (M5): Team and Enterprise owners install the plugin by default or sync it from a repository; Enterprise Managed Auth for enterprise ShapeDiver customers.
- **Claude Tag** (Slack) and scheduled reports (M5), for example a weekly model statistics report.

## 7. Milestone deltas

| Milestone | Claude-specific work | Exit |
| --- | --- | --- |
| M0 | Claude layer and repo-root marketplace; dashboard tab with buttons 1 and 2 | Installs from the marketplace in Claude Code and via Customize > Plugins on claude.ai; routing evals pass |
| M1 | `userConfig`; `.mcpb` (checksummed, attested); SessionStart hook (connection, account, key expiry); button 3 | Dashboard to "list my models" in under 10 minutes in Claude Code and Claude Desktop; no secret in any transcript |
| M2 | `rhino-mcp` dependency active; `Yak` step in Claude Code | End-to-end Grasshopper flow passes on Windows and Apple Silicon macOS |
| M3 | Connector link (button 4); OAuth redirect URIs registered | claude.ai web user connects with one click plus sign-in; Cowork gets account tools |
| M4 | Anthropic directory submission for plugin and connector; pre-submission checklists | Both listings approved |
| M5 | Organization rollout, Enterprise Managed Auth, Claude Tag | As demand shows |

## 8. Acceptance tests

Run on Windows and Apple Silicon macOS, for each surface in section 1 where the capability exists: install, skill routing (evals), account connection, "list my models", local compute verification, Rhino launch, upload flow. Plus `claude plugin validate --strict` in CI, and `claude plugin eval` with and without the plugin, locally until evals move into CI (main plan).

## 9. Open questions

- [ ] Can a Claude Code plugin depend on one from another marketplace (`rhino-mcp@McNeel`)?
- [ ] Will Claude Code adopt Agent Plugins (anthropics/skills discussion #1931)? If so, the generated Claude layer can shrink.
- [ ] Is there a one-click plugin install link on claude.ai?
- [ ] Does Cowork reach Rhino MCP in local sessions?
- [ ] Does Claude Code ask before a skill reads its own reference files when the plugin comes from a GitHub marketplace (plugin cache)? From a local-folder marketplace it does: on 2026-11-30 (Windows, 2.1.332, auto mode) `shapediver-setup` reading `references/client-claude.md` brought up "Read outside the working directories", and on macOS a headless run denied the same read. To check right after the release; if it asks, the setup and router skills should need no reference file for the common answers. Partly answered on 2026-12-01 (macOS, 2.1.333, auto mode, installed from `shapediver/agent-plugins` at v0.1.0, session started in the home folder): `shapediver-setup` read `references/client-claude.md` from `~/.claude/plugins/cache/shapediver/shapediver/0.1.0/` with `cat` through Bash, "Allowed by auto mode", no prompt. Still open: the Read tool and default mode.
- [ ] (M1) Rhino MCP's code tools: the default approval for an MCP tool such as `run_csharp` or `run_python`, whether the prompt shows the tool's arguments, whether an auto mode skips the prompt, and whether the tool's destructive hint changes any of this. Partly answered on 2026-11-30 (Claude Code 2.1.332, default permission mode): every MCP tool asks by default, read-only ones too, and the `run_csharp` prompt shows the full script. Auto mode, checked on 2026-11-30 (Windows, Rhino 8, 2.1.332, where auto mode is the default): the three `run_csharp` calls of a run with library scripts ran without any prompt, so the skill's plain-words announcement before each script is the user's only notice. The destructive hint is still open. Until verified, the plugin README says how to set these tools to Ask or Deny (main plan, "Code in Rhino").
- [x] (M1) Claude Desktop tool approval: answered 2026-12-03 (Windows): auto mode is Desktop's default permission mode; it checks each call and runs low-risk ones without asking, so the read-only ShapeDiver tools ran without a prompt on macOS and Windows although the permissions page shows "approval required". Whether `export_computation_log` asks in auto mode is still to see.
- [ ] (M1) Is the secret of a `.mcpb` extension encrypted at rest? Check the extension-settings file for the secret as plain text, without printing it, at the next Desktop install.
- [ ] (M2) Browser for the local development loop: which browser tool the agent has here, whether it opens the deployed App Builder against `127.0.0.1` (local-network access prompt, and whether the user's one-time grant persists), whether it runs JavaScript in the page, reads the console and network log, screenshots the WebGL canvas, and clicks or drags at coordinates in it.

## 10. Sources

- [Create a Claude Code plugin](https://code.claude.com/docs/en/plugins/create), [Add components to a plugin](https://code.claude.com/docs/en/plugins/components)
- [Plugin feature support across platforms](https://claude.com/docs/plugins/platform-support), [Plugin structure and testing](https://claude.com/docs/plugins/build)
- [Authentication for connectors](https://claude.com/docs/connectors/building/authentication.md), [Directory connectors vs custom connectors](https://claude.com/docs/connectors/building/directory-vs-custom.md)
- [mcneel/RhinoAI](https://github.com/mcneel/RhinoAI): `cc-plugin` and `connector`
- [Should Anthropic join the Agent Plugins specification? (#1931)](https://github.com/anthropics/skills/discussions/1931)
