# ShapeDiver Agent Plugins

One plugin package, `shapediver`, that brings ShapeDiver to AI assistants: Claude, OpenAI Codex and ChatGPT, Google Antigravity, Mistral Vibe and xAI Grok Build.

**Status: M0 in review, M1 in progress.** The skills-only package for Claude, Codex and Antigravity is in review on branch `task/SS-10660`; the local server with account access (M1) is being built on `task/SS-10661` ([plan](docs/plan/m1-implementation.md)).

- Plan: [`docs/plan/`](docs/plan/README.md)
- Working on this repository with an AI agent: [`AGENTS.md`](AGENTS.md)

## Layout

```
.claude-plugin/ .agents/plugins/ .grok-plugin/   marketplace files (generated, from M0)
plugins/shapediver/                              the plugin package
servers/shapediver-mcp/                          MCP server source (from M1)
packaging/mcpb/                                  Claude Desktop extension manifest (.mcpb, from M1)
tools/build/                                     generator and per-client overrides
evals/                                           skill evals, run per client
docs/plan/                                       main plan and one document per client
```
