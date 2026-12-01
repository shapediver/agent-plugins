# Prerequisites

Everything here is a one-time setup on the user's machine. Docs:
[Rhino MCP Platform](https://mcneel.github.io/RhinoAI/docs/) and the
[ShapeDiver plugin for Grasshopper](https://help.shapediver.com/doc/shapediver-plugin-for-grasshopper).

## 1. Rhino and Grasshopper

- Rhino 8 or newer. Rhino 9 includes Rhino MCP. On Rhino 8 it comes as the Rhino MCP
  Platform package, which lists Rhino 8.19 as the build it was published for; check the
  package page for the current minimum.
- It does not support Intel Macs.

## 2. ShapeDiver Plugin

Install through Rhino's Package Manager:

1. In Rhino run `_PackageManager`.
2. Search for `ShapeDiver` and install the latest version.
3. Restart Rhino.

Or from a terminal (default Rhino 8 install on Windows):

```powershell
& "C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver
```

Notes:

- Remove old manual installs. If an earlier version was copied into the Grasshopper
  Components folder, delete the ShapeDiver files from it (`.gha` and `.dll` files whose
  names start with `ShapeDiver` or `Sd`, plus `BitmapComponent.gha`, `GrasshopperBitmap.dll`,
  `GrasshopperHyperGoo.dll`, `GrasshopperHyperGooComponents.gha`).
- If several package versions are installed, keep only the current one under
  `%APPDATA%\McNeel\Rhinoceros\packages\8.0\ShapeDiver`.
- The App Builder components, Construct JSON, Parse JSON, and Direct Data Output are part
  of this plugin. Their set depends on the installed plugin version. Update with
  the Package Manager (or `Yak.exe update ShapeDiver`) when a component the task needs is
  missing.
- Uploading a definition needs a ShapeDiver account. Uploading is not part of this skill.

### Update the ShapeDiver plugin

Run these only after the user approves, then restart Rhino. Use the Rhino version the user
has (8 or 9); the paths are for a default install.

PowerShell on Windows:

```powershell
& "C:\Program Files\Rhino 8\System\Yak.exe" install ShapeDiver
& "C:\Program Files\Rhino 9\System\Yak.exe" install ShapeDiver
```

Shell on macOS:

```sh
"/Applications/Rhino 8.app/Contents/Resources/bin/yak" install ShapeDiver
"/Applications/Rhino 9.app/Contents/Resources/bin/yak" install ShapeDiver
```

The Rhino 9 path on macOS was checked on 2026-11-28; the Rhino 9 path on Windows follows the
Rhino 8 layout and is not checked yet.

## 3. Rhino MCP

**Rhino 9:** Rhino MCP ships with Rhino (the RhinoAI plug-in in the Rhino install); there is
nothing to install, and its router is inside the Rhino install. Take the router path from the
`MCPConnect` mcp.json tab. Do not tell a Rhino 9 user to install the `Rhino-MCP-Platform`
package.

**Rhino 8:** install the Rhino MCP Platform package through Rhino's Package Manager:

1. In Rhino run `_PackageManager`.
2. Search for `Rhino-MCP-Platform` and install it.
3. Restart Rhino.

Or from a terminal:

```powershell
& "C:\Program Files\Rhino 8\System\Yak.exe" install Rhino-MCP-Platform
```

Update with the Package Manager, or run `Yak.exe update Rhino-MCP-Platform` from the same
folder as above. On macOS the Yak executable is
`/Applications/Rhino 8.app/Contents/Resources/bin/yak`. File paths below use the Windows
layout. On macOS take the router path from the `MCPConnect` dialog.

## 4. Start the Server

In Rhino run `MCPStart`. It reports when the server is ready. The server often starts by
itself with Rhino, but not reliably, so run `MCPStart` when a client cannot see Rhino.
The default port is 10500. If the port is taken, the plugin picks the next free one.

The platform writes a listener file for each running Rhino under
`%APPDATA%\McNeel\Rhinoceros\ai\listeners`. The router executable in the package folder
finds Rhino through that file, so a client config does not need a port.

## 5. Connect the AI Client

Run `MCPConnect` in Rhino. The dialog has three tabs:

- **Install:** one-click config for clients it detects (for example Claude Code, Codex,
  Gemini CLI, LM Studio). Clients it does not detect have no Install button.
- **Prompt:** text you paste into the AI client so it configures itself.
- **mcp.json:** the raw JSON config for manual entry.

For a client the dialog does not detect (Cursor was not detected when this was written),
use the mcp.json tab and add the entry to the client's MCP config by hand.

For Cursor that is `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "rhino": {
      "command": "<path to rhino-mcp-router.exe in the Rhino-MCP-Platform package folder>"
    }
  }
}
```

On Windows with Rhino 8, `MCPConnect` gives `%APPDATA%\McNeel\Rhinoceros\ai\bin\rhino-mcp-router.exe`
(Rhino-MCP-Platform 0.4.0): a copy outside the package folder, so it survives package updates.
The package folder holds the same router under
`%APPDATA%\McNeel\Rhinoceros\packages\8.0\Rhino-MCP-Platform\<version>\router\<win-x64 or win-arm64>\`;
with Rhino 9 it is inside the Rhino install (see section 3). Take the exact path from the
`MCPConnect` mcp.json tab rather than composing it.

After the config is saved, restart the client or toggle the `rhino` server off and on.
The tools then appear with the server name as the namespace (for example `user-rhino` in
Cursor).

Verify: ask the client to list the available Rhino tools. `g1_start`,
`g1_search_components`, `g1_place_component`, `g1_connect`, `g1_solve_graph`, and
`run_csharp` should be present.

## Troubleshooting

| Symptom                                                              | Fix                                                                                                                                       |
| :------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| Client sees no tools, or the server shows an error                   | Run `MCPStart` in Rhino. Then toggle the server in the client. Clients cache a failed start.                                              |
| `'C:\Users\First' is not recognized` in the client's MCP log         | Seen with Cursor: it ran the router path through `cmd` without quoting it, so a path with a space (a Windows user name with a space) was split. Use the 8.3 short path. In PowerShell: `(New-Object -ComObject Scripting.FileSystemObject).GetFile("<path>").ShortPath`. Confirm it with `Test-Path`. |
| The short path stops working after a plugin update                   | The package version folder changed. Use the `ai\bin` path from `MCPConnect`, which stays the same, or regenerate the short path.          |
| The server runs on a port other than 10500                           | Fine. The router discovers it from the listener file. Check the Rhino command line for the reported port.                                 |
| Rhino 9 target                                                       | The router defaults to Rhino 8. Add `"args": ["-v", "9"]` to the `rhino` server entry in the client config. The `gh2_*` tools need Rhino 9, and this skill uses the `g1_*` tools.                                                          |
| `run_csharp` answers `Unknown command: _-ScriptEditor`               | Rhino has not set up its script editor yet (a fresh Rhino 8 does that on the first run). Ask the user to run `ScriptEditor` once in Rhino, wait until every language shows "Language Successfully Initialized", close the editor, then repeat the script. Do not switch to `run_python` or to the no-code path because of it. |
| `MCPStart` is not a Rhino command                                    | The package is not installed or Rhino was not restarted after install.                                                                    |
| `g1_*` tools exist but search finds no ShapeDiver components         | The ShapeDiver plugin is not installed, or Grasshopper loaded before it finished. Restart Rhino, then reinstall or update the plugin.    |
| ShapeDiver plugin fails to load                                      | Remove old manual installs and extra package versions (see section 2). One reported fix for a load error is enabling "Memory load *.GHA assemblies" in Grasshopper's Developer Settings. |

The skill must not edit the user's client config, install packages, or restart Rhino
unless the user asks.
