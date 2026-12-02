# AGENTS.md

Guidance for AI coding agents working in this repository (Claude Code, Codex, Antigravity, Vibe, Grok Build and others).

## Start here

1. Read [`docs/plan/main-plan.md`](docs/plan/main-plan.md) completely before changing anything.
2. For client-specific work, read only that client's document in [`docs/plan/clients/`](docs/plan/clients/).
3. The plan is the source of truth. If code and plan disagree, stop and say so. When a decision changes, update the plan in the same pull request.

## Rules

- Build shared behavior from the main plan, and client behavior only from that client's document. A client document never changes how shared files behave for other clients.
- "To verify" marks an open fact: write a test for it first, then record the result in that client document's open questions.
- Use the fixed names from the main plan verbatim: plugin and marketplace `shapediver`, plugin directory `plugins/shapediver/`, servers `shapediver-local` and `shapediver`, variables `SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET`, `SHAPEDIVER_PLATFORM_URL`.
- Hand-edit only source files (`plugins/shapediver/plugin.json`, `mcp.json`, `skills/`, `assets/`, `client-hooks/`, `README.md`, `PRIVACY.md`, `LICENSE`, `tools/build/overrides/`). Everything else under `plugins/shapediver/` and the root marketplace files are generated; never edit them by hand.
- Never create `hooks/hooks.json`, `agents/`, `commands/` or `rules/` at `plugins/shapediver/`; several clients load those paths automatically.
- No top-level `bin/` inside the plugin. Every configured path starts with `./` or a plugin-root variable and stays inside the plugin.
- One version for plugin, server and every manifest, taken from `plugins/shapediver/plugin.json`.
- No secrets anywhere: not in files, examples, tests, logs or commit messages. Never ask a user to paste a key into a chat.
- Skills refer to tools by function, never by a client-specific tool prefix.
- Code that a skill runs inside Rhino through Rhino MCP follows "Code in Rhino" in the main plan's security section; the rule lives there, not here.
- Every skill except the router is one kind (setup, act or build) and follows "Skills and routing" in the main plan: act skills use tools and never write code to reach the account; build skills write code and never act on the account; each API fact lives in one reference file.

## Current state

M0 is released as v0.1.0 (2026-12-01): see the [M0 implementation plan](docs/plan/m0-implementation.md) for work packages, the release record and what is still open. M1 is on `task/SS-10661` and follows the [M1 implementation plan](docs/plan/m1-implementation.md); infrastructure comes first, and the owner has deferred skill evals for now. M1 ships without local compute; the local development loop is M2 (D21). Each milestone has its own implementation plan and review. Open decisions are listed under "Risks, open questions, next steps" in the main plan and under "Decisions and inputs" in the M0 and M1 implementation plans.

## Definition of done for a change

- Generator run and generated files committed (from M0).
- All validators pass (from M0).
- Evals pass for every changed skill, and its TypeScript examples compile (`npm run check:examples`).
- Plan updated if behavior or a decision changed.
