# Use ShapeDiver with your AI assistant

Page title: **Use ShapeDiver with your AI assistant**

This document gives the content for the tabs of this page. The platform frontend team builds the page outside this repository. There is one tab per wave-1 client.

## Tab: Claude

**Button: Add to Claude Code**

Copy-to-clipboard for these two commands. The user pastes each one into Claude Code.

```
/plugin marketplace add shapediver/agent-plugins
/plugin install shapediver@shapediver
```

**Button: Add to claude.ai**

Link to Customize > Plugins. The user adds the marketplace `shapediver/agent-plugins`, then installs ShapeDiver.

**Works without an account:** the ShapeDiver skills for App Builder, Viewer and backend code, and setup help.

**Note:** account access in Claude Code and Claude Desktop comes with M1.

## Tab: ChatGPT / Codex

**Command:**

```
codex plugin marketplace add shapediver/agent-plugins
```

**Or in the ChatGPT desktop app:** Plugins > **+** > Add marketplace, with source `shapediver/agent-plugins`.

**Deep link:** `codex://plugins/install/shapediver?marketplace=shapediver`. Use it once the marketplace is added.

**Works without an account:** the ShapeDiver skills for App Builder, Viewer and backend code, and setup help.

**Note:** account access comes with M3.

## Tab: Antigravity

**Command:**

```
agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver
```

The Antigravity App picks up the plugin.

**Works without an account:** the ShapeDiver skills for App Builder, Viewer and backend code, and setup help.

**Note:** account access comes with M3, unless the configuration variables are verified.

## Final note

The repository is private until the release. The buttons go live at the release.
