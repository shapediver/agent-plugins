# M0 manual install matrix

This matrix lists the manual install checks for each client surface. Testers run them on Windows and on Apple Silicon macOS before the M0 release. Automated checks live in CI; this document covers what CI cannot do.

The repository is private until the release. Testers need access to the repository to run these checks.

Record each result in the empty result cells. Write "pass" or "fail", and add a short note if something differs from the expected result.

## Claude Code

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | `/plugin marketplace add shapediver/agent-plugins`, then `/plugin install shapediver@shapediver` | The marketplace is added and the plugin installs without error. | | |
| Skills appear | `claude plugin details shapediver` | The output lists the ShapeDiver skills. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin from Claude Code's plugin list. | The plugin and its skills no longer appear. | | |

## claude.ai (Customize > Plugins)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | In Customize > Plugins, add the marketplace `shapediver/agent-plugins`, then install ShapeDiver. | The marketplace is added and the plugin installs without error. | | |
| Skills appear | Open the ShapeDiver plugin in Customize > Plugins. | The ShapeDiver skills are listed. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin in Customize > Plugins. | The plugin and its skills no longer appear. | | |

## ChatGPT desktop app (Codex)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | In the app, open Plugins, click **+**, choose Add marketplace, and enter the source `shapediver/agent-plugins`. Then install ShapeDiver. | The marketplace is added and the plugin installs without error. | | |
| Check plugin list | Open the plugin list. | Exactly one ShapeDiver entry in the plugin list. | | |
| Skills appear | Open the ShapeDiver plugin. | The ShapeDiver skills are listed. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin from the plugin list. | The plugin and its skills no longer appear. | | |

## Codex CLI

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | `codex plugin marketplace add shapediver/agent-plugins`, then run `/plugins` and install ShapeDiver. | The marketplace is added and the plugin installs without error. | | |
| Check plugin list | Run `/plugins`. | Exactly one ShapeDiver entry in the plugin list. | | |
| Skills appear | Open the ShapeDiver plugin in `/plugins`. | The ShapeDiver skills are listed. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin in `/plugins`. | The plugin and its skills no longer appear. | | |

## Antigravity App

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | In a terminal, run `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver`. | The command finishes without error. | | |
| App picks it up | Open the Antigravity App. | ShapeDiver appears in the App. | | |
| Skills appear | Open the ShapeDiver plugin in the App. | The ShapeDiver skills are listed. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin in the App. | The plugin and its skills no longer appear. | | |

## Antigravity CLI (`agy`)

| Step | Command or action | Expected result | Windows result | macOS result |
| --- | --- | --- | --- | --- |
| Install | `agy plugin install https://github.com/shapediver/agent-plugins/plugins/shapediver` | The command finishes without error. | | |
| Skills appear | Start an `agy` session and open the ShapeDiver plugin. | The ShapeDiver skills are listed. | | |
| Routing, setup | Ask: "How do I connect my ShapeDiver account?" | `shapediver-setup` answers. The assistant never asks for a key. | | |
| Routing, build | Ask: "Embed my ShapeDiver model in my website" | An App Builder or viewer skill answers. | | |
| Routing, act | Ask: "List my ShapeDiver models" | The assistant says account access is not available yet and when it arrives. | | |
| Uninstall | Remove the plugin from the CLI. | The plugin and its skills no longer appear. | | |
