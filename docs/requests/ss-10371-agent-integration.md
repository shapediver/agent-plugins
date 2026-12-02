# Local compute for AI agents: what the agent loop needs from the plugin

Brief for an agent or developer implementing this in `shapediver/ShapeDiverGrasshopperPlugin`, follow-up to SS-10371 (local compute, PR #701, merged into `dev` on 2026-11-20). Written 2026-12-02 from the `dev` branch and from the plan of the ShapeDiver agent plugin (`shapediver/agent-plugins`, `docs/plan/main-plan.md`, section "Local development loop"; Jira SS-10661 and SS-10662).

Follow the repository's own `AGENTS.md` / `CLAUDE.md` for build, test and commit rules. This brief adds no rule that overrides them. Where a name, folder or route below does not fit the plugin, choose a better one and document it; the consumer adapts to what is documented.

## Context

**The goal.** AI agents (Claude Code, Codex, Antigravity and others) run the full local development loop on the user's computer:

1. **Edit** the open Grasshopper document through McNeel's Rhino MCP.
2. **Serve** it with local compute, started by a Rhino command the agent runs through Rhino MCP.
3. **Check the data** through `shapediver-local`, the agent plugin's local MCP server: interface, outputs and exports for given values, and the Grasshopper messages of the solve.
4. **Check in the browser**: the agent opens the App Builder app against local compute in its own browser tool and works it as a user would. It sets parameters, interacts in the 3D scene, runs exports, changes themes live, and reads the console, the network log and screenshots.
5. **Reload** after a save or a refresh event, and go back to 1.

No upload, credits or key while iterating. The same loop serves Viewer apps and App Builder forks that the agent writes against a locally served document.

**Who does what.**

| Piece | Owner | Role |
| --- | --- | --- |
| Rhino MCP | McNeel | Reads and edits the canvas, runs Rhino commands |
| Local compute | This repository | Serves the document through the Geometry Backend API on `127.0.0.1`; tells other programs what it serves; sends the reload event |
| `shapediver-local` | Agent plugin | Finds served documents, opens sessions, computes and exports, gives the agent the App Builder link |
| Browser | The agent's client | Opens the app, clicks, drags, runs JavaScript in the page, screenshots |
| App Builder, Viewer | Their teams | Pages that are easy to test (named controls, ready signal, scene hook) |

**What follows for local compute.**

- **The Geometry Backend API stays the one contract.** Agents test against local compute as if it were the online backend; every difference becomes a wrong conclusion after upload. Answer supported calls exactly like the Geometry Backend, `501` for the rest (as now), and add local-only things only under `/api/v2/local/` (as `local/resolve` already does). Keep the contract tests.
- **Everything an agent needs is machine-readable.** Text in the Rhino command line and a menu click work for people, not for agents. Discovery goes through files, start and stop through a command, and solve problems through an API answer.
- **No MCP server, agent API or browser automation in the plugin.** Rhino MCP accepts no tools from other plugins (checked in its code), the agent's client brings the browser, and `shapediver-local` is the agent-facing layer. The plugin only has to serve, describe and signal.
- **The ticket stays as it is.** It is random per start, checked when a session opens, and served only on `127.0.0.1`. The agent plugin treats it as a loopback-only session identifier (decided 2026-12-02), because the agent's browser must open the link that carries it; it is still never sent anywhere but its own port. No additional authentication is needed.

## Priorities

| ID | Change | Why | Priority |
| --- | --- | --- | --- |
| A | Discovery file per served document | `shapediver-local` cannot find a document or its ticket today | Must |
| B | Bounded port range | The consumer validates ports; today they count up without limit | Must, small |
| C | Rhino command: start, stop, list, refresh; no browser when an agent starts it | Agents cannot click a menu item; the refresh event spares the user's file a save per iteration | Must for agents |
| D | Grasshopper messages of the last solve | An agent cannot see why an output is empty or wrong | Should |
| E | Capability manifest in the Yak package | Agents adapt to the installed version and its features | Should |
| F | `GET /api/v2/local/info` | Cheap liveness and identity check; capabilities of the running plugin | Should |
| G | Behaviour under agent load | Agents send many fast changes while Rhino MCP also needs the UI thread | Should |
| H | macOS | Many agent users are on Apple Silicon Macs; Rhino MCP supports them | Should, or say it is Windows-only |
| I | `GET /api/v2/local/guide` | Short text for agents on what local mode supports | Could |

A, B and C are what the agent loop waits for. Say which plugin release each item lands in.

## A · Discovery file

**Where.** One folder per user. Proposed:

| OS | Folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\ShapeDiver\LocalCompute\` |
| macOS | `~/Library/Application Support/ShapeDiver/LocalCompute/` |

Create the folder when local compute first starts. On macOS the folder is `0700` and each file `0600`. On Windows `%LOCALAPPDATA%` is already limited to the user; do not widen its ACL.

**One file per running server,** named `<port>.json`. Ports are unique while servers run; document ids are not (a copy of a file has the same `DocumentID`, as `GrasshopperLocalDocument` notes).

**Content.** UTF-8 JSON, no BOM, under 4 KB:

```json
{
  "schema": 1,
  "host": "127.0.0.1",
  "port": 8765,
  "ticket": "3f2b0c9e8d7a4b6c9e1f2a3b4c5d6e7f",
  "document_id": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
  "document_name": "chair.gh",
  "document_path": "C:/Users/me/Models/chair.gh",
  "pid": 12345,
  "plugin_version": "1.35.0",
  "rhino_version": "8.19.25132.1001",
  "started_at": "2026-12-02T09:15:00Z"
}
```

| Field | Rule |
| --- | --- |
| `schema` | Integer, `1`. Raise it only for a breaking change. |
| `host` | Always `127.0.0.1`. The consumer rejects any other value. |
| `port` | The port the server listens on (within the range of B). |
| `ticket` | `LocalComputeServer.Ticket`, as is. |
| `document_id` | `GH_Document.DocumentID.ToString("N")`. May repeat for copies of a file. |
| `document_name` | File name of the document, or Grasshopper's display name for an unsaved document. |
| `document_path` | Full path as the OS gives it; `null` for a document never saved. |
| `pid` | `Process.GetCurrentProcess().Id` of Rhino, so a consumer can ignore files left by a crashed Rhino. |
| `plugin_version`, `rhino_version` | Strings. |
| `started_at` | UTC, ISO 8601. |

**Lifecycle.**

- Write the file after `server.Start()` succeeded and before anything is printed or opened. Write it atomically: `<port>.json.tmp` in the same folder, then rename over `<port>.json`.
- Delete it on every path that stops the server: `GrasshopperLocalDocument.Stop`, `StopAll` (Rhino closing), the document being removed (`LocalComputePriority.OnRemoved`), and the `catch` branch of `Start`. A missing file is not an error.
- When the plugin loads (`LocalComputePriority.PriorityLoad`, not in headless worker mode), delete files whose `pid` is not a running process. Leave files of other running Rhino instances alone.
- Never write discovery files in headless worker mode (`RunningInHeadlessShapeDiverWorkerMode`).
- A failure to write or delete is one line in the Rhino command line and does not stop local compute.

**Where the code goes.** `SdLocalCompute` has no Rhino dependency; keep it that way. Proposed: a small `LocalComputeDiscovery` class in `SdLocalCompute` with `Write(folder, entry)`, `Delete(folder, port)` and `CleanStale(folder, isRunning)`, called from `ShapeDiverForGrasshopper/LocalCompute`, which knows the document, the versions and the OS folder.

## B · Bounded port range

`LocalComputeHost` keeps `_nextPort` and increments it on every start, so ports grow without bound over a long Rhino session. Change it so every start takes the first free port from 8765 up to and including 8864 (100 ports). With none free, start fails with the existing "No free local port." message. Document the range.

## C · Rhino command

A scriptable command, proposed name `ShapeDiverLocalCompute`, for the active Grasshopper document:

| Option | Does |
| --- | --- |
| `Start` | As the menu item (`StartActive`). Option `OpenBrowser=Yes|No`: the menu keeps opening the browser; an agent passes `No`, because it opens the app in its own browser. |
| `Stop` | As `StopActive`. |
| `List` | One line per served document of this Rhino: name, port, saved or unsaved. |
| `Refresh` | Sends the same event on `GET /api/v2/events` that a save sends, without saving, so App Builder reloads after an agent's edit. |

The scripted form works without dialogs, for example `-_ShapeDiverLocalCompute _Start _OpenBrowser=_No _Enter`. Printing the App Builder link stays as it is.

Optional, if cheap: an "Auto refresh" toggle that sends the event after every completed canvas solve (debounced, at most one per second), for people who iterate without saving too.

## D · Grasshopper messages of the last solve

When an output is empty or wrong, the agent needs the reason: which components turned red or orange, and their messages.

- Fill the Geometry Backend fields where the API has them, as the worker does: `msg`, `status_computation` and `status_collect` of each output and export in the specification's `ResOutput`.
- Add `GET /api/v2/local/messages?sessionId=<id>` (local-only, same ticket rule as `local/resolve`): the runtime messages of the session's last solve, one entry per message, with level (`error`, `warning`, `remark`), component name, nickname, instance id and text. At most 200 entries; say when the list was cut.
- Keep the normal Geometry Backend answers unchanged; the messages are an addition.

## E · Capability manifest in the Yak package

A JSON file the build writes into every Yak package flavour, next to `manifest.yml` in the folder Yak installs. Proposed name `shapediver-capabilities.json`:

```json
{
  "schema": 1,
  "plugin": "ShapeDiver",
  "plugin_version": "1.35.0",
  "rhino_versions": ["8", "9"],
  "appbuilder_schema_version": "<the App Builder settings schema version the components write>",
  "features": {
    "local_compute": true,
    "local_compute_discovery": 1,
    "local_compute_command": true,
    "local_compute_messages": true
  },
  "known_quirks": [
    { "id": "short-stable-id", "versions": "<=1.35.0", "text": "One or two sentences an agent can act on." }
  ]
}
```

- `features`: booleans for presence, integers for versioned formats (`local_compute_discovery` is the discovery `schema` the build writes).
- `known_quirks` starts empty unless the team knows quirks agents should know.
- Optional: `version-notes.md` next to it, under 20 KB, with the user-facing changes of the last two releases.
- The consumer looks under Yak's per-user package folder: `%APPDATA%\McNeel\Rhinoceros\packages\<8.0|9.0>\ShapeDiver\<version>\` on Windows and `~/Library/Application Support/McNeel/Rhinoceros/packages/<8.0|9.0>/ShapeDiver/<version>/` on macOS. If the file sits in a framework subfolder, say which.

## F · `GET /api/v2/local/info`

Next to `local/resolve` and protected the same way: `Authorization: Bearer <ticket>` of this server is required (`HasThisTicket`), otherwise 401. No solve, no session. Answer:

```json
{
  "document_id": "…", "document_name": "chair.gh", "document_path": "…",
  "port": 8765, "plugin_version": "1.35.0", "rhino_version": "…",
  "sessions_open": 2, "busy": false,
  "capabilities": { "…": "the content of shapediver-capabilities.json" }
}
```

No ticket in the answer. Add the route to the contract test's list of local-only routes.

## G · Behaviour under agent load

Agents drag sliders and click faster than people, and Rhino MCP edits need the same UI thread as solves.

- Keep the queue of waiting customizations bounded. When a newer customization of the same session arrives while an older one still waits, the older one may be answered as superseded instead of solved, if App Builder copes with that (check with the App Builder team; otherwise keep solving all).
- Never hang. A request that waits longer than a limit (proposed 60 seconds, documented) gets the specification's error shape with a clear "busy" message, not a dropped connection.
- Say in `local/info` whether a solve is running (`busy`).

## H · macOS

`StartActive` and `StopActive` sit under `#if USE_WINDOWS_FORMS`. If local compute does not run on Mac builds, say so, and say whether it is planned: the agent plugin then marks the browser half of the loop as Windows-only for now.

## I · `GET /api/v2/local/guide`

Optional. Plain text or Markdown, under 8 KB: what local mode supports and what answers `501` (from `LOCAL_COMPUTE_ENDPOINTS.md`), the reload behaviour, and that values never become defaults. Same ticket rule as F.

## Tests

In `SdLocalComputeTests` (no Rhino):

- Start writes `<port>.json` with every field of A; the content parses; `host` is `127.0.0.1`; the file appears only by rename.
- Stop, `StopAll` and a failed start remove the file; removing a missing file is fine.
- Two documents give two files with different ports; a copy of a document (same `DocumentID`) gets its own file.
- `CleanStale` removes files whose `pid` is not running and keeps the others.
- Ports: first free from 8765; a freed port is reused; with 8765 to 8864 taken, start fails.
- On macOS, folder `0700` and file `0600` (skip on Windows).
- `local/info` and `local/messages`: 401 without or with a wrong `Authorization`; 200 with this server's ticket; no ticket in any body; `local/info` triggers no solve.
- A refresh sends exactly one event and saves nothing.
- A request that waits past the limit gets the "busy" error.

Live, in Rhino 8 (Windows, and macOS if supported): start from the menu and from the command with `OpenBrowser=No`; check the file and `local/info`; break a component and read `local/messages`; run `Refresh` with App Builder open and see it reload without a save; close the document and check the file is gone; kill Rhino, restart, and check the stale file is removed on load.

## Done when

- A, B and C are merged into `dev` with their tests and released in a plugin version whose release notes say so.
- `LOCAL_COMPUTE_ENDPOINTS.md` documents the discovery folder, the file format, the port range, the command and every new route.
- The answers to the questions below are in the comment thread of SS-10371.

## Do not

- Do not listen on anything but `127.0.0.1`, and do not send the ticket anywhere but in the App Builder link and to its own port.
- Do not put the ticket into a log file, a crash report or a file outside the discovery folder.
- Do not add a setting or environment variable that moves the discovery folder; consumers rely on the fixed folder.
- Do not change Geometry Backend answers to suit agents; add local-only routes instead.
- Do not build browser automation, screenshots or an MCP server into the plugin.

## Questions to answer

1. Does local compute run on macOS builds (see H), and if not, is it planned?
2. Which plugin release first ships local compute, and which ships A, B and C?
3. Are the two Bugbot findings from PR #701 fixed (a closed session answered 409 instead of 404 or 410; baked blocks left after a failed export)? `LOCAL_COMPUTE_ENDPOINTS.md` reads as if both are.
4. Is any proposed name, folder or route a problem?

## What the consumer does with it

For reference; this is work in `shapediver/agent-plugins` (M2), not here. `shapediver-local` reads `*.json` from the fixed folder, ignores files over 64 KB, with another `host`, a port outside 8765 to 8864, or a `pid` that is not running, and checks each with `local/info`. It sends the ticket only to that document's own port, one request at a time per document. It gives the agent the App Builder link for the document it names (`get_local_app_link`), lists served documents without their tickets (`list_local_documents`), reads `local/messages` after a solve, and serves the capability manifest as MCP resources.
