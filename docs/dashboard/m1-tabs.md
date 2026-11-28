# Use ShapeDiver with your AI assistant (M1)

Page title: **Use ShapeDiver with your AI assistant**

This document supersedes `m0-tabs.md` for the M1 release. It gives the content for the tabs of the same page. The platform frontend team builds the page outside this repository. There is one tab per wave-1 client. The Claude tab gets the account buttons; the other tabs say what works without an account.

## Tab: Claude

**Button 1: Add to Claude Code**

Copy-to-clipboard for these two commands. The user pastes each one into a Claude Code session, not into a shell. The key dialog appears on `/plugin install`, and only inside a session.

```
/plugin marketplace add shapediver/agent-plugins
/plugin install shapediver@shapediver
```

After the install, the dialog asks for the access key ID and the access key secret. To change the key later, the user runs `/plugin configure shapediver@shapediver` inside a session.

**Button 2: Add to claude.ai**

Link to Customize > Plugins. The user adds the marketplace `shapediver/agent-plugins`, then installs ShapeDiver.

**Works without an account:** the ShapeDiver skills for App Builder, Viewer and backend code, and setup help.

**Account tools on claude.ai:** not yet. They come with a browser sign-in later.

**Button 3: Download for Claude Desktop**

Link to the signed `shapediver-<version>.mcpb` asset of the latest GitHub release of `shapediver/agent-plugins`. The user opens the downloaded file. Claude Desktop shows its install dialog. The dialog asks for the access key ID and the access key secret. Only the secret is masked and kept in secure storage.

**Create key for AI assistants**

Button on the ShapeDiver dashboard. It creates a key with these settings:

| Setting | Value |
| --- | --- |
| Preset | Read-only |
| Expiry | 90 days |
| Description | `<client> – <device>`, for example "Claude Code – work laptop" |
| Secret | Shown once. The user copies it straight into the client's dialog. |

**Fallback text when the platform does not offer the button yet:**

> Create an API token under Settings > Developers with exactly these read-only scopes: `models-read`, `saved-states-read`, `organizations-read`, `users-read`, `notifications-read`, `user-model-sessions-read`, `organization-model-sessions-read`, `tokens`. Set the expiry to 90 days. Enter the key only in the client's dialog, never in a chat. To revoke it, go to Settings > Developers.

**Key rules (show under the buttons):**

- Enter the key only in the client's own dialog. Never paste it into a chat.
- To revoke a key, go to Settings > Developers.

**Works with your account:**

- list your models and read their inputs and outputs;
- inspect a model;
- compute and export a model (these may use credits);
- read saved states and embed links;
- performance and usage analysis of your models (`shapediver-model-insights`).

## Tab: ChatGPT / Codex

**Command:**

```
codex plugin marketplace add shapediver/agent-plugins
```

**Or in the ChatGPT desktop app:** Plugins > **+** > Add marketplace, with source `shapediver/agent-plugins`.

**Deep link:** `codex://plugins/install/shapediver?marketplace=shapediver`. Use it once the marketplace is added.

**Works without an account:** the ShapeDiver skills for App Builder, Viewer and backend code, setup help, and local compute once the Grasshopper plugin release with local compute is out.

**Account access:** comes later through a browser sign-in. Until then the account tools answer "not connected". The user does not enter a key here.

## Tab: Antigravity

**Command:**

```
agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver
```

The Antigravity App picks up the plugin.

**Works without an account:** the ShapeDiver skills for App Builder, Viewer and backend code, setup help, and local compute once the Grasshopper plugin release with local compute is out.

**Account access:** comes later through a browser sign-in. Until then the account tools answer "not connected". The user does not enter a key here. (The M0 condition on Antigravity's configuration variables is closed: there is no key entry before the browser sign-in.)

## Notes for the frontend team

- The `.mcpb` link (button 3) must point to the GitHub release asset. The file name carries the version, and the asset changes with every release. Do not hard-code a version; resolve the latest release asset.
- Button 3 appears only from the M1 release on. Until then, show buttons 1 and 2 only.
- No key is ever shown on this page, with one exception: the one-time secret display after "Create key for AI assistants". Show the secret once, with a copy button, and never store it in the page or in the URL.
- Do not put the key ID, the device name or any other personal detail in a link or query string.
- The Antigravity text above replaces the M0 note that depended on verified configuration variables.
