# shapediver plugin

ShapeDiver for AI assistants. The plugin gives Claude, ChatGPT and Codex, and Google Antigravity the ShapeDiver skills: guidance for building App Builder setups, Viewer code and backend integration code, and help with setting up your account. It is one package for all of these clients.

## Install

### Claude Code

```
/plugin marketplace add shapediver/agent-plugins
/plugin install shapediver@shapediver
```

### claude.ai

In Customize > Plugins, add the marketplace `shapediver/agent-plugins`, then install ShapeDiver.

### ChatGPT desktop app and Codex CLI

```
codex plugin marketplace add shapediver/agent-plugins
```

In the ChatGPT desktop app, you can also open Plugins > **+** > Add marketplace and enter the source `shapediver/agent-plugins`. Then install ShapeDiver from the plugin list.

### Antigravity

```
agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver
```

The Antigravity App picks up the plugin automatically.

## What works now (M0)

M0 ships skills only. There is no server and no account access yet. The assistant can:

- write App Builder setups;
- author App Builder apps in your open Grasshopper document through McNeel's Rhino MCP;
- write Viewer code and backend integration code;
- give setup guidance.

Code the assistant writes for you (Viewer, backend and App Builder code) calls ShapeDiver's APIs only when you run it, with your own key, from your own environment.

## Grasshopper: code in Rhino

The Grasshopper skill edits the definition open in Rhino through McNeel's Rhino MCP. Rhino MCP's tools place, wire and solve components; for anything else the assistant runs C# inside Rhino through Rhino MCP's `run_csharp` tool (Python through `run_python` only for what C# cannot do). It uses the skill's fixed library scripts first, and short scripts of its own only when no tool or library script does the job. Code run this way runs as you, inside Rhino.

We add no extra ask: your client's permission for `run_csharp` decides whether you are asked before each script. The skill tells the assistant:

- to say in plain words what each script will change, and what changed;
- to ask you first before installing anything, restarting Rhino, reading or writing files outside the open document, reaching the network from Rhino, starting other programs, running Rhino commands that save, export or run scripts, placing components that read files or reach the network, or deleting components you placed;
- never to put package lines in a script, read credentials or environment variables, use the ShapeDiver Rhino plugin's login, upload or publish functions from a script, or print anything that looks like a credential.

These are instructions to the assistant. The control you can enforce is your client's permission for Rhino MCP's code tools. Save your `.gh` file before the first edit: one Grasshopper Undo reverts a library script, but Rhino MCP's own tools record no undo step.

To be asked before every script, set `run_csharp`, `run_python` and `run_command` to Ask. `run_command` belongs in the list because a Rhino command can start a script too (`RunPythonScript`, `RunScript`, `ReadCommandFile`, a macro); with Ask you see each command and decline those. To block scripts entirely, set all three to Deny; that blocks every other Rhino command as well. Client settings match whole tools, not single commands:

- **Claude Code:** in `settings.json` (yours, the project's, or managed settings for an organization), add the tools to `permissions.ask` or `permissions.deny`, for example `"permissions": { "ask": ["mcp__rhino__run_csharp", "mcp__rhino__run_python", "mcp__rhino__run_command"] }`. The part between `mcp__` and the tool name is the name of your Rhino MCP server; the `/mcp` command shows it. A rule with arguments in brackets, such as `mcp__rhino__run_command(RunPythonScript)`, is skipped when the settings load; only a hook of your own can check a command's text. A deny in any settings file, managed settings included, wins over an ask or allow elsewhere.
- **Codex:** in `~/.codex/config.toml`, `default_tools_approval_mode = "prompt"` in the `[mcp_servers.<your Rhino server>]` table makes every Rhino MCP tool ask. Codex also documents a setting for single tools, `approval_mode = "prompt"` in `[mcp_servers.<your Rhino server>.tools.run_csharp]` (and `.tools.run_python`, `.tools.run_command`), and `disabled_tools = ["run_csharp", "run_python", "run_command"]` to block them; we have not verified these with Rhino MCP yet.
- **Other clients:** use the client's per-tool settings for MCP servers. We have not verified them yet.

With `run_csharp` denied or missing, the skill does not switch to `run_python`; it still places and wires components, and tells you what it could not do or check.

## Coming next

- **M1:** account tools in Claude Code and Claude Desktop. You enter your key only in the client's secure prompt, never in the chat.
- **M3:** browser sign-in for every client, so each client can use your account without a key.

## Privacy

The plugin itself sends no data in M0. See [PRIVACY.md](PRIVACY.md) for details, and the [ShapeDiver privacy policy](https://www.shapediver.com/privacy).

## Licence

MIT. See [LICENSE](LICENSE).
