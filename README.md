# ShapeDiver Agent Plugins

One plugin package, `shapediver`, that brings ShapeDiver to AI assistants: Claude, OpenAI Codex and ChatGPT, Google Antigravity, Mistral Vibe and xAI Grok Build.

**Status: planning.** Nothing is installable yet. Milestone M0 (a skills-only package for Claude, Codex and Antigravity) is next.

- Plan: [`docs/plan/`](docs/plan/README.md)
- Working on this repository with an AI agent: [`AGENTS.md`](AGENTS.md)

## Layout

```
.claude-plugin/ .agents/plugins/ .grok-plugin/   marketplace files (generated, from M0)
plugins/shapediver/                              the plugin package
servers/shapediver-mcp/                          MCP server source (from M1)
tools/build/                                     generator and per-client overrides
evals/                                           skill evals, run per client
docs/plan/                                       main plan and one document per client
```
