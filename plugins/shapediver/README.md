# shapediver plugin

ShapeDiver for AI assistants. The plugin gives Claude, ChatGPT and Codex, and Google Antigravity the ShapeDiver skills: guidance for building App Builder setups, Viewer code and backend integration code, and help with setting up your account. It is one package for all of these clients.

## Install

### Claude Code

```
/plugin marketplace add shapediver/agent-plugins
/plugin install shapediver@shapediver
```

When the install asks for your access key ID and secret, enter them in Claude Code's own dialog. Claude Code keeps the secret in your operating system's secure storage and the key ID in Claude's settings. If you leave them empty, the account tools answer "not connected". The skills still work.

To enter or change the key later, run one of these:

- in a session: `/plugin configure shapediver@shapediver`;
- in a shell: `claude plugin configure shapediver@shapediver --values-stdin`. The command reads a JSON object with the two values from standard input, so the key never appears on the command line.

A changed key takes effect in the next session. An empty field in the dialog keeps the stored value, so to remove the key, uninstall the plugin: that removes the key ID and the secret.

**Create a key.** In the ShapeDiver dashboard, choose "Create key for AI assistants" if it is offered. Otherwise create an API token under Settings > Developers with read-only scopes and an expiry of 90 days. Enter the key only in the client's secure prompt. Never paste a key into a chat. To revoke a key, go back to the same place.

### Claude Desktop

Install the ShapeDiver extension file (`.mcpb`) from the [GitHub releases](https://github.com/shapediver/agent-plugins/releases) or from the ShapeDiver dashboard. Its install dialog asks for the access key ID and secret. Create the key as described above. On Windows, if opening the file does not start Claude, install it in Claude Desktop under Settings > Desktop app > Extensions > Install extension. Claude Desktop leaves the new extension switched off: open Settings > Customize > Connectors > ShapeDiver and switch it on. The same page lets you change the key later.

The file has no certificate signature yet, so Claude Desktop shows it as unsigned. Each release lists its SHA-256 sums in `SHA256SUMS`, and `gh attestation verify shapediver-<version>.mcpb --repo shapediver/agent-plugins` confirms that this repository's release workflow built it.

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

## What works now

Skills work in every client. The assistant can:

- write App Builder setups;
- author App Builder apps in your open Grasshopper document through McNeel's Rhino MCP;
- write Viewer code and backend integration code;
- give setup guidance.

Code the assistant writes for you (Viewer, backend and App Builder code) calls ShapeDiver's APIs only when you run it, with your own key, from your own environment.

**Account tools** work in Claude Code and Claude Desktop, once you have entered your key (see Install). The assistant can:

- list your models and read their inputs and outputs;
- compute and export a model;
- read saved states, embed links and credit usage;
- read computation statistics, computation logs and session analytics, and write a performance report on one of your models;
- list notifications.

Compute and export may use ShapeDiver credits of the model owner's account. Use the credit usage tool to check them.

On claude.ai on the web and on mobile the local server does not run, so the account tools are not there. Cowork runs it only in sessions on your own computer and never asks for the key, so its account tools answer "not connected". Both get account access later, with a browser sign-in. In the ChatGPT desktop app and Codex, Antigravity, Vibe and Grok Build, the local server runs, but its account tools answer "not connected" until a browser sign-in is available.

Work on a Grasshopper document open on your own computer comes with a later plugin update.

The account tools run on Node.js 20 or newer. The server is bundled with the plugin and downloads nothing at runtime.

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

- Upload and publish models, after you confirm each step.
- Browser sign-in for every client, so each client can use your account without a key.

## Privacy

The skills send no data themselves. The local server sends requests only to ShapeDiver, with your own key, and only in clients with account access. See [PRIVACY.md](PRIVACY.md) for details, and the [ShapeDiver privacy policy](https://www.shapediver.com/privacy).

## Licence

MIT. See [LICENSE](LICENSE).
