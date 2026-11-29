# Google Antigravity: App, CLI, IDEs

Plugins work on every Antigravity surface, and plugins installed through the CLI also
appear in the App.

| Surface | Skills | Account access | Rhino MCP |
| :-- | :-- | :-- | :-- |
| Antigravity App (desktop) | Yes | Configuration variables only if verified secure; otherwise browser sign-in with the hosted connector | Yes, manual config |
| Antigravity CLI (`agy`) | Yes | Same as the App | Yes, manual config |
| IDE extensions (VS Code, Visual Studio, Eclipse) and Antigravity IDE | Yes | Same as the App | To verify |

## Install and update

**CLI and App:**

```
agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver
```

The App picks the plugin up automatically.

**Already have the Claude plugin?** `agy plugin import claude` imports it instead.

**IDE extensions and Antigravity IDE:** they read plugins from `~/.gemini/config/plugins/`.

The link `antigravity://customizations/marketplaces` opens the App's Marketplace page,
but no install link for a specific plugin exists. A listing in Antigravity's partner
marketplace is planned.

**Update.** The exact update steps are to verify.

## Dashboard button

**Add to Antigravity** shows the `agy plugin install` command above and says that the App
picks it up. After the partner-marketplace listing it shows
`agy plugin install shapediver@antigravity-plugins-partners` and Customizations >
Marketplace in the App instead.

## Account access

- Antigravity asks for configuration variables a plugin declares, in a setup dialog.
  Whether those values are masked and stored securely is **to verify**. Only if that is
  confirmed does Antigravity get a key prompt with the local connector.
- Until then: no account access; it arrives with the hosted connector's browser sign-in.
  Do not point the user to **Create key for AI assistants** for Antigravity.
- What works now without an account: the skills, Grasshopper authoring through Rhino MCP,
  and local work.

## Rhino MCP

Check the platform limits in SKILL.md Step 5 first. McNeel has no Antigravity guide, and
its Gemini CLI guide is outdated. Options, in this order:

1. Install McNeel's Claude Code plugin (see the Claude reference), then run
   `agy plugin import claude`.
2. Or run `MCPConnect` in Rhino and add the router with the command it prints to the
   shared `~/.gemini/config/mcp_config.json`.

Rhino MCP in the IDE extensions is to verify.

**ShapeDiver Grasshopper plugin.** Through `agy`'s shell after explicit approval, then
restart Rhino (whether the App's agent has a shell tool is to verify):

- Windows: `"C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver`
- macOS: `"/Applications/Rhino 8.app/Contents/Resources/bin/yak" install ShapeDiver`

This version gives the command; it does not run it.

## To verify

- Detecting Antigravity from the environment.
- Whether configuration variables are masked and stored securely.
- Shell tool in the App; Rhino MCP in the IDE extensions.
- Update commands.
