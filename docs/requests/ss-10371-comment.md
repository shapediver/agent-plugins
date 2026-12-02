Hi Michael,

local compute is the piece the agent plugin was waiting for, so thank you. Before more work goes into it, here is how we plan to use it, so that we build towards the same thing.

**The goal.** The main goal of the agent plugin is a full local development loop with AI agents (Claude Code, Codex, Antigravity and others). The agent works on the user's computer in a loop:

1. **Edit:** it edits the open Grasshopper document through McNeel's Rhino MCP.
2. **Serve:** it starts local compute for that document.
3. **Check the data:** it reads the interface, outputs, exports and Grasshopper errors for given values.
4. **Check in the browser:** it opens the App Builder app against local compute in its own browser and tests it like a user would. It moves sliders, picks and drags things in the 3D scene, runs exports, changes the theme live, and reads the console and screenshots.
5. **Repeat:** after a reload, it goes back to step 1.

No upload, credits or key while iterating. The same loop serves Viewer apps and App Builder forks that the agent writes against a locally served model.

**Who does what.** Rhino MCP edits the canvas. Local compute serves the document. Our local MCP server (`shapediver-local`) finds served documents, computes and exports through them, and hands the agent the App Builder link. The agent's own client brings the browser. App Builder and the Viewer should be easy to test; that is a separate ask to their team.

**What this means for local compute, so we avoid wrong turns:**

- **The Geometry Backend API stays the one contract.** Agents treat local compute as the online backend, so every difference becomes a surprise after upload. The current approach is right: same answers for what is supported, `501` for the rest, contract tests against the specification. Local-only additions go under `/api/v2/local/`, like `local/resolve`.
- **Agents need machine-readable hooks, not text and clicks.** An agent can't read the App Builder link out of the command line reliably, and it can't click a menu item. It can read a file, run a Rhino command and call a route.
- **Nothing agent-specific inside Rhino.** Please don't build an MCP server, an agent API, browser automation or screenshots into the plugin. Rhino MCP accepts no tools from other plugins, and the browser belongs to the agent's client. The plugin only needs to serve, describe and signal.
- **The ticket can stay as it is.** It is random per start and loopback-only. We plan to let the agent's browser open the link that carries it, so no extra authentication is needed. Please keep it loopback-only, as it is now.

**What we ask for**, most important first:

1. **A discovery file per served document**: port, ticket, document, Rhino process id, in a fixed folder per user, removed when the server stops.
2. **A fixed port range**, for example 8765 to 8864. Today the next port counts up for as long as Rhino runs.
3. **A Rhino command**: start (optionally without opening the browser), stop, list, and refresh. Refresh sends the reload event without saving, so the agent doesn't overwrite the user's file on every iteration.
4. **The Grasshopper messages of the last solve**, so the agent sees why an output is empty.
5. **A capability manifest** in the Yak package and a small `local/info` route: version and features of the installed plugin.
6. **Sensible behaviour under load.** Agents change values quickly while Rhino MCP also needs the UI thread. A clear "busy" error is better than a hang.

Items 1 to 3 are what the agent loop is waiting for; the rest can follow.

The attached brief has the details for whoever implements it, person or agent: file format and folders, lifecycle, routes, tests, and what not to do. The names and folders are proposals; we adapt to whatever you document.

Questions for you:

- Does local compute run on macOS builds? The start and stop code sits under `#if USE_WINDOWS_FORMS`, and many agent users are on Macs.
- Which plugin release will first ship local compute, and which items above could be in it?

Related: SS-10661 (agent plugin M1) and SS-10662 (M2, where the local loop lands). The full plan is in `docs/plan/main-plan.md` of `shapediver/agent-plugins`, section "Local development loop".

Thanks!
Mathias
