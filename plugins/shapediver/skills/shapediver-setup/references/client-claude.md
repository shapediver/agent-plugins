# Claude: Claude Code, Claude Desktop, Cowork, claude.ai

One plugin installs on four Claude surfaces, and each loads a different part of it. A
plugin installed on a claude.ai account also syncs to Claude Code at the next session start.

| Surface | Skills | Account access | Rhino MCP |
| :-- | :-- | :-- | :-- |
| Claude Code (terminal, IDE, Desktop Code tab) | Yes | Local connector: key in the install dialog; later the hosted connector | Yes, McNeel's `rhino-mcp` plugin |
| Claude Desktop chat | Yes | Local connector: `.mcpb` extension; later the hosted connector | Yes, McNeel's `connector.mcpb` |
| Cowork | Yes | Hosted connector only (browser sign-in) | To verify |
| claude.ai web and mobile | Yes | Hosted connector only (browser sign-in) | No |

## Install and update

**Claude Code.** Run both commands inside a Claude Code session, one after the other:

```
/plugin marketplace add shapediver/agent-plugins
/plugin install shapediver@shapediver
```

Inside a session matters: the key dialog appears on `/plugin install` inside a session,
not on `claude plugin install` in a shell.

**claude.ai, Cowork, Claude Desktop chat.** Open Customize > Plugins, add the marketplace
repository `shapediver/agent-plugins`, and install ShapeDiver. There is no one-click
install link on claude.ai (to verify with Anthropic).

**Claude Desktop extension (local connector).** The dashboard offers a signed `.mcpb`
file (Download for Claude Desktop). Opening it shows Claude Desktop's install dialog, which
asks for the key.

**Update.** The exact update steps are to verify. Point the user to the plugin manager:
`/plugin` in Claude Code, Customize > Plugins on claude.ai.

## Dashboard buttons ("Use ShapeDiver with Claude" tab)

| Button | What it does | Available |
| :-- | :-- | :-- |
| Add to Claude Code | Copies the two Claude Code commands above (two pastes, not one click) | Now |
| Add to claude.ai | Opens Customize > Plugins with the marketplace repository to add | Now |
| Download for Claude Desktop | Signed `.mcpb` that asks for the key in Desktop's install dialog | Now |
| Connect ShapeDiver | Prefilled custom-connector link on claude.ai | With the hosted connector |
| Create key for AI assistants | Read-only key, 90-day expiry, secret shown once | Now, if the dashboard offers it; otherwise Settings > Developers |

## Account access

- **Claude Code (local connector):** the install dialog asks for the access key ID, the
  access key secret (stored in the operating system's secure storage, not in
  `settings.json`) and an optional platform URL. The user types them there, never in the chat.
- **Claude Desktop chat (local connector):** the `.mcpb` install dialog asks for the same
  values. Only the access key secret is masked and kept in secure storage; the key ID is not.
- **Cowork and claude.ai web and mobile:** no per-user key prompt. Account tools arrive
  with the hosted connector's browser sign-in. Cowork does not prompt for the key dialog,
  even in local sessions.
- Claude Code and Claude Desktop chat have account tools now; check the connection with
  `whoami` (SKILL.md Step 3).

## Rhino MCP

Check the platform limits in SKILL.md Step 5 first.

**Claude Code.** McNeel's Claude Code plugin `rhino-mcp@McNeel`, from the marketplace in
the `mcneel/RhinoAI` repository. It brings `/launch-rhino` and `/install-mcp`, and its
launcher finds the right Rhino router. ShapeDiver plans to declare it as a dependency;
whether a Claude Code plugin can depend on one from another marketplace is to verify.
Until then the user installs McNeel's plugin from that marketplace in the same way as
ShapeDiver's (`/plugin marketplace add mcneel/RhinoAI`, then install `rhino-mcp` from the
`/plugin` menu; the exact install ID is to verify).

**Claude Desktop chat.** McNeel's `connector.mcpb`.

**Cowork.** Whether Cowork reaches Rhino MCP in local sessions is to verify. Say so.

**claude.ai web and mobile.** No Rhino MCP.

**ShapeDiver Grasshopper plugin.** In Claude Code the user can run the install from a shell
after explicit approval, then restart Rhino:

- Windows: `"C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver`
- macOS: `"/Applications/Rhino 8.app/Contents/Resources/bin/yak" install ShapeDiver`

This version gives the command; it does not run it.

## To verify

- Detecting the Claude surface from the environment.
- Cross-marketplace dependency on `rhino-mcp@McNeel`, and McNeel's exact install ID.
- One-click plugin install link on claude.ai.
- Cowork's reach to Rhino MCP.
- Update commands.
- Changing the key of the Claude Desktop extension. (Claude Code: `/plugin configure
  shapediver@shapediver` inside a session, checked 2026-11-28.)
