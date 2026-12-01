# xAI Grok Build

Grok Build is in beta. ShapeDiver supports it from a later plugin update; until then it
may work but is not tested. Say so. The official surface is the CLI on macOS, Linux and
Windows; editors drive it through ACP and use the CLI's `~/.grok` setup.

| Surface | Skills | Account access | Rhino MCP |
| :-- | :-- | :-- | :-- |
| Grok Build CLI | Yes | Browser sign-in with the hosted connector; none before | Yes |
| Editors via ACP | Same as the CLI | Same as the CLI | Same as the CLI |

## Install and update

Before the marketplace listing, add the repository as a marketplace and install from it.
Grok names the marketplace after the repository, so the plugin is `shapediver@agent-plugins`:

```
grok plugin marketplace add shapediver/agent-plugins
grok plugin install shapediver@agent-plugins --trust
```

Or from a clone: `grok plugin install ./plugins/shapediver --trust` in the repository.

After the planned listing in xAI's plugin marketplace: `/marketplace`, or
`grok plugin install shapediver`.

**Update.** The exact update steps are to verify.

## Dashboard button

**Add to Grok Build** (planned) shows the clone, validate and install commands above.

## Account access

- No account access before the hosted connector. Grok Build documents no per-plugin
  secret prompt.
- With the hosted connector, Grok prompts the user to connect their account.
- Once the plugin has MCP servers: Grok Build also loads MCP servers from
  `~/.claude.json`, `.cursor/mcp.json` and project `.mcp.json` files. Ask the user to
  check for a second `shapediver` server there.

## Rhino MCP

Check the platform limits in SKILL.md Step 5 first.

1. Users who set up Rhino MCP for Claude Code at user scope may already have it, because
   Grok reads `~/.claude.json`. Ask the user to check whether Rhino's tools are listed.
2. Otherwise run `MCPConnect` in Rhino and add the router with `grok mcp add` and the
   command `MCPConnect` prints. The exact `grok mcp add` syntax is to verify: send the user
   to Grok's own help for that command rather than guessing.

**ShapeDiver Grasshopper plugin.** Through Grok's shell after explicit approval, then
restart Rhino:

- Windows: `"C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver`
- macOS: `"/Applications/Rhino 8.app/Contents/Resources/bin/yak" install ShapeDiver`

This version gives the command; it does not run it.

## To verify

- Detecting Grok Build from the environment.
- Command to add a self-hosted marketplace.
- `grok mcp add` syntax.
- An official Grok Build desktop app.
