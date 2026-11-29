# Mistral Vibe

Vibe's plugin support is experimental and may change between releases. ShapeDiver
supports Vibe from a later plugin update; until then it may work but is not tested. Say so.

| Surface | Skills | Account access | Rhino MCP |
| :-- | :-- | :-- | :-- |
| Vibe CLI | Yes | Browser sign-in with the hosted connector; none before | Yes, manual config |
| Vibe Desktop | To verify | To verify | To verify |
| VS Code extension | To verify | To verify | To verify |
| Vibe Code web, Work mode | Not from this plugin | To verify | No |

## Install and update

Vibe has no install-from-Git command. A plugin is a folder:

- for the user: `~/.vibe/plugins/shapediver/`
- for one trusted project: `./.vibe/plugins/shapediver/`

The folder holds the contents of `plugins/shapediver` from the repository
`shapediver/agent-plugins`. The dashboard will show a copyable command for this; until
then the user copies that folder there themselves. Then run `/reload-plugins` in Vibe.

**Already have the Claude plugin?** `/vibe:import` imports it.

Skills appear as `/shapediver:<skill-name>`.

**Update.** Vibe pins plugin content per session: after replacing the folder, run
`/reload-plugins` or start a new session.

## Dashboard button

**Add to Mistral Vibe** (planned) shows the copy command and `/reload-plugins`, or
`/vibe:import`.

## Account access

- No account access before the hosted connector. Vibe has no per-plugin secret prompt.
- With the hosted connector the user signs in with `/mcp login shapediver`.
- Once the plugin has MCP servers: if the user's Vibe `config.toml` defines a server
  named `shapediver` or `shapediver-local`, Vibe disables the plugin's server. Ask the
  user to check for such an entry.

## Rhino MCP

Check the platform limits in SKILL.md Step 5 first.

1. Vibe also loads Claude Code plugins, so McNeel's Claude Code plugin copied into
   `~/.vibe/plugins/` may work. Its launcher path uses a Claude-only variable that Vibe may
   not expand: to verify.
2. Otherwise run `MCPConnect` in Rhino and add the router with the command it prints to
   Vibe's `config.toml`.

**ShapeDiver Grasshopper plugin.** Through Vibe's shell after explicit approval, then
restart Rhino:

- Windows: `"C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver`
- macOS: `"/Applications/Rhino 8.app/Contents/Resources/bin/yak" install ShapeDiver`

This version gives the command; it does not run it.

## To verify

- Detecting Vibe from the environment.
- Whether Vibe Desktop and the VS Code extension load plugins from `~/.vibe/plugins/`.
- Whether Vibe runs natively on Windows.
- McNeel's Claude Code plugin in Vibe.
