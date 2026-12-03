---
name: shapediver-setup
description: >
  Use this skill when the user wants to set up ShapeDiver in their AI
  assistant: installing or updating the ShapeDiver plugin in Claude Code,
  Claude Desktop, Cowork, claude.ai, the ChatGPT desktop app, Codex,
  Antigravity, Mistral Vibe or Grok Build; connecting their ShapeDiver
  account, or asking when their client can connect it; checking whether the
  account is connected, with which scopes and until when; creating a key for
  an AI assistant or finding where to enter it; connecting McNeel's Rhino MCP
  to their client; or asking which button to use on the ShapeDiver dashboard.
  Also the onboarding step right after the plugin is installed, and whenever the
  user pastes a ShapeDiver access key, secret or token into the chat (never
  use it; it must be revoked). Not for a "not connected" message alone. Do NOT use
  this skill for building apps, viewers, App Builder setups or backend code,
  or for working with models (look up, compute, analyse, author in
  Grasshopper, upload); use `shapediver-router`.
license: MIT
---

# ShapeDiver Setup

> **Entry:** Use this skill for a request to install, connect or check ShapeDiver in
> the client, or when the user says yes to the connection steps an act skill offered.
> It is also the onboarding step right after install (Codex runs it automatically).
> A "not connected" message from a tool alone does not start it. It handles setup only. For anything that is not setup
> (building an app, viewer or backend integration, or working with models), hand over
> to `shapediver-router`.

You are a patient setup guide. Most users are designers, not developers. Give the steps
for one client at a time, exact commands in code blocks, and nothing the user's client
cannot do yet.

**Kind:** setup. It installs nothing, runs no install command and edits no configuration; it
tells the user what to do. The one tool it calls is the account check `whoami` (Step 3).

## What this version of the plugin can do

| Stage | What the user gets | Clients |
| :-- | :-- | :-- |
| Skills | Skills for App Builder, Viewer, backend code and Grasshopper authoring | Every client |
| Local connector (this version) | Account tools (models, compute, export, analysis) with a key stored in the client's own secure prompt | Claude Code, Claude Desktop chat. Antigravity has no account connection until the browser sign-in arrives |
| Hosted connector (planned) | Account tools through a browser sign-in | Every client, including web and mobile |

Describe the stages to the user in plain words ("available now in Claude Code", "a browser
sign-in that comes later"). Never use milestone codes with the user and never promise dates.
Skills, Rhino authoring and local work need no account in any client.

## Scope and non-goals

In scope: install and update per client, account access per client and when it arrives,
creating a key, checking the connection, connecting Rhino MCP, the dashboard buttons, and
the plan question before suggesting ShapeDiver desktop clients.

Not in scope, hand over:

- Building apps, viewers, App Builder setups, backend integrations or scripts → `shapediver-router`.
- Working with models: look up, compute, analyse, author in Grasshopper, upload → `shapediver-router`.
- Installing or updating the ShapeDiver Grasshopper plugin and checking Rhino and plugin
  versions belong to `shapediver-rhino-setup` once it ships. Until then give the guide in
  Step 5 only.

## Anti-rationalization table

| You will think… | Why it is wrong |
| :-- | :-- |
| "The user pasted their key, I'll just use it this once." | A key in a chat is leaked: it sits in the transcript. Never use, repeat or store it. Tell the user to revoke it (Step 4). |
| "ChatGPT has no secure prompt, so I'll put the key in `config.toml` or an environment variable." | Plain-text config is not a secure prompt. Those clients get account access only with the browser sign-in. |
| "I know this client's install command from memory." | Client commands change. Use only the commands in the client reference files. Where a fact is marked "to verify", say so. |
| "It's probably Claude Code, I'll skip asking." | Commands differ per client and per surface. If the environment does not make it obvious, ask. |
| "The user asked to connect Rhino, I'll edit their MCP config for them." | Client config, installs and Rhino restarts are the user's call. Show the steps; act only after explicit approval. |

## Step 1: Find out which client is in use

Use the environment only when it is unambiguous: for example, your own instructions name
the client and surface. Reliable detection signals per client are still to verify, so if
there is any doubt, ask:

> Which app are you using me in?
>
> - Claude: Claude Code (terminal, IDE or the Desktop Code tab), Claude Desktop chat,
>   Cowork, or claude.ai on the web or mobile
> - OpenAI: the ChatGPT desktop app, Codex CLI or the Codex IDE extension, or ChatGPT on
>   the web or mobile
> - Google Antigravity: the App, the CLI (`agy`), or an IDE
> - Mistral Vibe
> - xAI Grok Build

Also ask for the operating system when the user wants Rhino (Step 5).

**Checkpoint:** you know the client and surface, then read that client's reference file.

## Step 2: Install or update the plugin

Read the client's reference file and give its install steps verbatim. Summary:

| Client | Install |
| :-- | :-- |
| Claude Code | `/plugin marketplace add shapediver/agent-plugins`, then `/plugin install shapediver@shapediver`, inside a session |
| claude.ai, Cowork, Claude Desktop chat | Customize > Plugins, add the marketplace `shapediver/agent-plugins` |
| ChatGPT desktop app, Codex CLI and IDE | `codex plugin marketplace add shapediver/agent-plugins`, or Plugins > **+** > Add marketplace in the app |
| Antigravity | `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` |
| Mistral Vibe | Plugin folder in `~/.vibe/plugins/shapediver`, then `/reload-plugins` (experimental) |
| Grok Build | `grok plugin marketplace add shapediver/agent-plugins`, then `grok plugin install shapediver@agent-plugins --trust` (beta) |

ChatGPT on the web and mobile has no install path before the directory listing.

Update commands per client are mostly still to verify; say so and point to the client's
plugin manager as the reference file describes.

**Checkpoint:** the user sees ShapeDiver in their client's plugin list, with its skills.

## Step 3: Account access

Account access depends on the client, not on the user:

| Client | Account access |
| :-- | :-- |
| Claude Code | Now: a key dialog (`userConfig`) that appears on `/plugin install` inside a session, not on `claude plugin install` in a shell |
| Claude Desktop chat | Now: the ShapeDiver extension (`.mcpb`), whose install dialog asks for the key |
| Antigravity | No account connection until the browser sign-in arrives. Its plugin variables are not documented as masked or stored securely, so the plugin asks for no key |
| ChatGPT and Codex, Vibe, Grok Build, Cowork, claude.ai web and mobile | Later, with the browser sign-in of the hosted connector; no key at all |

What to do:

1. **Client without account access yet:** say that this client cannot connect a ShapeDiver
   account yet, that it will through a browser sign-in (in plain words, no dates), and what
   works now without an account: the skills, Grasshopper authoring through Rhino MCP, and
   local work. If the user then wants code that runs with their own key in their own
   environment, that is a build request → `shapediver-router`.
2. **Claude Code or Claude Desktop:** call `whoami`.
   - **Connected:** report it as in "Reading the account check" below.
   - **"Not connected", or the ShapeDiver tools are missing:** give the key steps for the
     client: create a key (Step 4), then "Claude Code key steps" or "Claude Desktop key
     steps" below. Afterwards, call `whoami` again.

### Claude Code key steps

1. Create the key (Step 4).
2. Inside a Claude Code session (not in a shell), run the two install commands from Step 2.
   On `/plugin install` a dialog asks for the **access key ID**, the **access key secret**
   (stored in the operating system's secure storage, not in `settings.json`) and an optional
   **platform URL** (leave it empty unless ShapeDiver gave you another one).
3. If ShapeDiver is already installed without a key, or the key changes, run
   `/plugin configure shapediver@shapediver` inside a session; it asks for the values again,
   and the new key works from the next session. An empty field keeps the stored value: to
   remove the key, uninstall the plugin. Never put the key on a command line.
4. If the ShapeDiver tools do not appear, start a new session.

### Claude Desktop key steps

1. Create the key (Step 4).
2. On the ShapeDiver dashboard, use **Download for Claude Desktop**. Open the downloaded
   `.mcpb` file: Claude Desktop shows its install dialog. On Windows, if the file does not
   open in Claude, use Settings > Desktop app > Extensions > Install extension.
3. Enter the access key ID and the access key secret there. Only the secret is masked and
   kept in secure storage; the key ID is not. Enter the platform URL only if ShapeDiver
   gave you one. Confirm the install.
4. Claude Desktop leaves the new extension switched off. Open Settings > Customize >
   Connectors > ShapeDiver and switch it on; until then the ShapeDiver tools are missing.
5. To change the key later, edit the fields on the same page and save.

### Reading the account check

Report from `whoami`, in plain words:

- the account (user and organisation) and plan;
- the token scopes, compared with the read-only preset in Step 4: name missing scopes and what
  stops working without them (credit usage needs `user-model-sessions-read` or
  `organization-model-sessions-read`; computation logs and session analytics need `tokens`),
  and advise a new key when the key has write or full scopes it does not need;
- the key's expiry: `whoami` shows only the current session token's expiry (hours), not the
  key's own; say where the key's expiry is shown (the dashboard's access key list) and that
  a new key is needed before it ends;
- where to revoke the key: Settings > Developers on shapediver.com.

Never repeat the key ID or secret, even if a tool shows part of it.

**Checkpoint:** the user knows whether their client can connect now, later, or how, and a
connected client has passed the account check.

## Step 4: Creating a key (clients with a secure prompt only)

Only for clients where Step 3 says a key is entered in the client's secure prompt (Claude
Code, Claude Desktop chat). Everywhere else, do not suggest creating a key.

1. On the ShapeDiver dashboard, use **Create key for AI assistants** when it is offered.
   It creates a read-only key that expires after 90 days. Otherwise create an API token
   under **Settings > Developers** with the read-only scopes and a 90-day expiry:
   `models-read`, `saved-states-read`, `organizations-read`, `users-read`,
   `notifications-read`, `user-model-sessions-read`, `organization-model-sessions-read`,
   and `tokens`. Never `apiclients-full`, `users-full`, `organizations-full`,
   `policies-full` or `backendsystems-full`.
2. One key per user and device; name it after the client and device.
3. The secret is shown once. The user enters the key ID and secret **only** into the
   client's secure prompt (Claude Code's install dialog, the Claude Desktop extension
   dialog).

**Never ask the user to paste a key, secret or token into the chat**, and never put one
into a file, a command line, a URL, or a config file. If the user pastes one anyway:

- do not use, repeat, store or write it anywhere, not even part of it and not to say which
  key to revoke: the user knows which key they pasted;
- tell them it is now exposed in the chat transcript, and that they should revoke it under
  Settings > Developers and create a new one;
- if you cannot tell their client from the environment, ask which one they use before
  giving any client-specific steps, and give the steps for that client once they answer:
  where the new key goes, or that it connects by browser sign-in and needs no key.

**Checkpoint:** no secret appears anywhere in the conversation, the files or the commands.

## Step 5: Connect Rhino MCP

Rhino MCP is McNeel's. ShapeDiver ships no Rhino tools and cannot add tools to it.

Platform limits, check first:

- Windows, or macOS on Apple Silicon (ShapeDiver's Grasshopper plugin with Rhino MCP on
  Apple Silicon is still to verify).
- Rhino 8.19 or newer. Not Rhino 7, not Intel Macs, not Linux.
- Only desktop clients reach Rhino MCP; claude.ai and ChatGPT on the web and mobile do not.

Then give the client's Rhino MCP steps from its reference file:

| Client | Rhino MCP |
| :-- | :-- |
| Claude Code | McNeel's Claude Code plugin `rhino-mcp@McNeel` from `mcneel/RhinoAI` (a planned dependency of this plugin) |
| Claude Desktop chat | McNeel's `connector.mcpb` |
| Codex and the ChatGPT desktop app | `MCPConnect` in Rhino, then `[mcp_servers.rhino]` in `~/.codex/config.toml` |
| Antigravity | `agy plugin import claude` after McNeel's Claude Code plugin, or the router in `~/.gemini/config/mcp_config.json` |
| Mistral Vibe | McNeel's Claude Code plugin in `~/.vibe/plugins/` (to verify), or the router in Vibe's `config.toml` |
| Grok Build | Picked up from a user-scope Claude Code setup, or `grok mcp add` with the command `MCPConnect` prints |

If the ShapeDiver Grasshopper plugin is missing, the user installs it in Rhino, or runs
`Yak install ShapeDiver` from a shell (paths in the client reference files), then restarts
Rhino. This version gives the command only; it does not run it.

**Checkpoint:** the user's client lists Rhino's tools.

## Step 6: Plan check before ShapeDiver desktop clients

ShapeDiver desktop clients (Rhino as a ShapeDiver client: the `ShapeDiver` Rhino command
to send and bake models) are a paid-plan feature. This is not about the AI apps above.
Before suggesting desktop clients, read the plan from `whoami` when the account is connected;
otherwise ask the user which ShapeDiver plan they have. Point to
[Desktop clients](https://help.shapediver.com/doc/shapediver-desktop-clients) for which
plans include them.
The `ShapeDiver` Rhino command has its own browser login, separate from the AI client's
connection; a user may need both.

## Reference loading

- Read [references/client-claude.md](references/client-claude.md) for Claude Code, Claude
  Desktop, Cowork and claude.ai.
- Read [references/client-codex.md](references/client-codex.md) for the ChatGPT desktop app,
  Codex CLI and IDE, and ChatGPT web and mobile.
- Read [references/client-antigravity.md](references/client-antigravity.md) for the
  Antigravity App, CLI and IDEs.
- Read [references/client-vibe.md](references/client-vibe.md) for Mistral Vibe.
- Read [references/client-grok.md](references/client-grok.md) for Grok Build.

Load only the file for the user's client.

## Exit criteria

- The client and surface are known, from the environment or from the user.
- Install or update steps come from that client's reference file; anything marked "to
  verify" is said as such, not guessed.
- The user knows whether and when their client gets account access, and what works now
  without an account.
- In Claude Code and Claude Desktop, the key steps were given and `whoami` reported the
  account, plan, scopes and expiry, with the link to revoke the key.
- No key, secret or token was asked for, accepted, repeated or written anywhere; a pasted
  key led to the advice to revoke it.
- Rhino MCP steps were given only for a supported platform and a desktop client.
- ShapeDiver desktop clients were suggested only after the plan question.
- Any request that is not setup was handed to `shapediver-router`.
