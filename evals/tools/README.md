# evals/tools

The API-based eval runner imported from `shapediver/agent-skills` (`run-evals.js`, `execute-evals.js`, `grade-evals.js`; usage in [../EVALS.md](../EVALS.md)).

It is kept only for quick task-quality checks of `evals/<skill>/evals.json`: does a skill's guidance lead to good output? It does not test routing, because it pastes the skill text into the prompt instead of letting a client choose the skill. Its query mode is therefore not a routing result either.

Routing evals run in the real clients with `npm run eval:claude`, `eval:codex` and `eval:antigravity`; see [../README.md](../README.md).

The scripts still use the paths of the old repository (`skills/<skill>/evals/`) and need adjusting before use here.
