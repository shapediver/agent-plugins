# OpenAI: ChatGPT desktop app, Codex CLI and IDE, ChatGPT web

Codex runs inside the ChatGPT desktop app and as the Codex CLI and IDE extension, on
Windows, macOS and Linux. Plugins are shared between ChatGPT and Codex. Codex runs this
skill right after the plugin is installed.

| Surface | Skills | Account access | Rhino MCP |
| :-- | :-- | :-- | :-- |
| ChatGPT desktop app (Codex) | Yes | Browser sign-in with the hosted connector; none before | Yes, manual config |
| Codex CLI and IDE extension | Yes | Same as the desktop app | Yes, manual config |
| ChatGPT web and mobile | To verify | Browser sign-in with the hosted connector only | No |

## Install and update

**Codex CLI:**

```
codex plugin marketplace add shapediver/agent-plugins
```

Then open `/plugins` in Codex and install ShapeDiver.

**ChatGPT desktop app:** Plugins > **+** > Add marketplace, with the source
`shapediver/agent-plugins`, then install ShapeDiver. Once the marketplace is added, the
link `codex://plugins/install/shapediver?marketplace=shapediver` opens the install flow
directly; before that it only opens the Plugins page.

**ChatGPT web and mobile:** no install path until the plugin is listed in OpenAI's plugin
directory (planned).

Exactly one ShapeDiver entry should appear in the plugin list. If there are two, say so;
which marketplace file Codex prefers is to verify.

Workspace admins can publish the plugin to their ChatGPT workspace for selected roles.

**Update.** The exact update steps are to verify; point the user to `/plugins` or the
app's Plugins page.

## Dashboard button

**Add to ChatGPT / Codex** shows `codex plugin marketplace add shapediver/agent-plugins`
and the app steps above. After the directory listing it opens the listing instead.

## Account access

- No account access before the hosted connector's browser sign-in. Codex has no secure
  per-user prompt for a local server's key.
- Never suggest putting a key into `config.toml`, an environment variable or a file as a
  workaround.
- What works now without an account: the skills, Grasshopper authoring through Rhino MCP,
  and local work. Code the user runs with their own key is a build request →
  `shapediver-router`.

## Rhino MCP

Check the platform limits in SKILL.md Step 5 first.

1. In Rhino, run `MCPConnect` and open its mcp.json tab.
2. Add the server to `~/.codex/config.toml` with the command and arguments from that tab:

   ```toml
   [mcp_servers.rhino]
   command = "<router path from the mcp.json tab>"
   args = [<the arguments from that tab>]
   ```

   Use the full path the tab shows: the router is usually not on the PATH, so the bare
   name `rhino-mcp-router` fails.

3. Restart Codex or the app, and check that Rhino's tools are listed.

Whether `codex plugin marketplace add mcneel/RhinoAI` installs McNeel's plugin directly is
to verify; do not offer it as the main path.

**ShapeDiver Grasshopper plugin.** Codex has a shell, so the user can run the install after
explicit approval, then restart Rhino:

- Windows: `"C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver`
- macOS: `"/Applications/Rhino 8.app/Contents/Resources/bin/yak" install ShapeDiver`

This version gives the command; it does not run it.

## To verify

- Detecting Codex or ChatGPT from the environment.
- Which marketplace file Codex uses when both exist.
- Skills on ChatGPT web and mobile.
- `codex plugin marketplace add mcneel/RhinoAI`.
- Update commands.
