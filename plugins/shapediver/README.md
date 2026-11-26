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
- write Viewer code and backend integration code;
- give setup guidance.

Code the assistant writes calls ShapeDiver's APIs only when you run it, with your own key, from your own environment.

## Coming next

- **M1:** account tools in Claude Code and Claude Desktop. You enter your key only in the client's secure prompt, never in the chat.
- **M3:** browser sign-in for every client, so each client can use your account without a key.

## Privacy

The plugin itself sends no data in M0. See [PRIVACY.md](PRIVACY.md) for details, and the [ShapeDiver privacy policy](https://www.shapediver.com/privacy).

## Licence

MIT. See [LICENSE](LICENSE).
