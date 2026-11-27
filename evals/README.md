# evals

Routing evals for the `shapediver` plugin, run per client (M0 plan, WP9). They check that each request reaches the right skill in the real client, with the plugin installed the way users install it.

## Cases

- `routing/cases.json`: `[{ "query", "expected_skill", "kind" }]`. `expected_skill` is a skill name, or `null` for requests that must not trigger any ShapeDiver skill. `kind` is `act`, `build` or another label; `act` and `build` cases form pairs on the same topic.
- `<skill>/eval_queries.json`: `[{ "query", "should_trigger" }]` (agentskills.io format). `true` means the skill must be used; `false` means it must not be.
- `<skill>/evals.json`: task-quality cases (agentskills.io format), run by `npm run eval:tasks:claude`; see "Task-quality evals" below. The routing runners do not read them.

Case ids are `routing-<nnn>-<slug>` and `<skill>-<nnn>-yes|no`; use them with `--case`.

## Running

Evals run locally on a developer machine with the developer's own client logins, before a pull request that changes skills is merged. Paste the Markdown summary into the pull request description. Running them in CI is decided later (it needs model keys in GitHub's secret store).

```bash
npm ci
npm run eval:claude                                  # all cases, Claude Code
npm run eval:codex -- --case embed --limit 1         # one case, Codex CLI
npm run eval:codex -- --provider openrouter          # Codex CLI with an OpenRouter key instead of a login
npm run eval:claude -- --source routing --max-cost-usd 2
npm run eval:antigravity                             # stub: manual check for now
```

| Option | Meaning |
| --- | --- |
| `--case <pattern>` | Only case ids matching the pattern (glob with `*`, otherwise substring) |
| `--limit <n>` | At most n cases |
| `--max-cost-usd <usd>` | Cost cap per run, default 5 |
| `--runs <n>` | Runs per case, default 1 |
| `--source all\|routing\|queries` | Which case files to use, default all |
| `--cases <file>` | Another routing cases file |
| `--model <model>` | Model passed to the client |
| `--concurrency <n>` | Claude only: cases run at once, 1-8 (default 1); same cost, shorter run |
| `--provider openrouter` | Codex only: use OpenRouter instead of a ChatGPT or OpenAI login (see below) |
| `--json` | Print the JSON summary instead of Markdown |
| `--keep-temp` | Keep the temporary workspace (converted cases, Codex event logs) |
| `--baseline` | Claude only: add the no-plugin baseline arm |

Per client:

- **Claude** (`tools/evals/src/claude.ts`): `claude plugin eval` reads cases only from a relative folder inside the plugin, and eval files must not ship in the package. Each run therefore copies `plugins/shapediver/` to a temporary folder, writes one `case.yaml` per case into its `evals/`, and runs `claude plugin eval` on the copy with one arm (`--ablation none`). The grader is `tool_used` on the Skill tool. The cost cap is Claude's own `--max-cost-usd` (list-price estimate).
- **Codex** (`tools/evals/src/codex.ts`): uses a temporary `CODEX_HOME`, adds this checkout as a marketplace, installs `shapediver@shapediver`, then runs `codex exec --json` per case in an empty, read-only working folder. A skill counts as used when a command reads its `SKILL.md`. Login: `~/.codex/auth.json` is copied into the temporary home when it exists; with a login in the system keychain, set `CODEX_API_KEY`. The cost cap is an estimate from token usage at deliberately high assumed prices.

  Without a ChatGPT or OpenAI login, `--provider openrouter` writes OpenRouter into the temporary home's `config.toml` (Responses API, model `openai/gpt-6.1-sol`, Codex's default family; `--model` picks another OpenRouter model). Codex reads the key from `OPENROUTER_API_KEY` at request time; the key is never written to a file or put on the command line. Set the variable yourself, for example from 1Password with an env file that holds only the item reference:

  ```bash
  # openrouter.env, outside the repository:
  # OPENROUTER_API_KEY="op://<vault>/<item>/<field>"
  op run --env-file=openrouter.env -- npm run eval:codex -- --provider openrouter
  ```
- **Antigravity** (`tools/evals/src/antigravity.ts`): a stub until a non-interactive `agy` run is verified. Use the manual routing check in [docs/testing/m0-install-matrix.md](../docs/testing/m0-install-matrix.md).

## Thresholds and results

- At least 90% correct triggering per skill and client (correct runs / runs).
- No misrouted `act` or `build` case from `routing/cases.json`.
- A run that hits the cost cap, fails to log in or is refused by the model provider for credits or rate (HTTP 402 or 429) is partial and does not pass; the Codex runner stops at the first such refusal and lists the remaining cases as not run.

Each run prints a Markdown summary and writes `evals/results/<client>-<date>.json` (ignored by git). Exit code 0 is pass, 1 is fail, 2 is a partial run or usage error.

## Task-quality evals

`npm run eval:tasks:claude` checks whether a skill's guidance leads to a good answer. Each
case in `<skill>/evals.json` becomes a `claude plugin eval` case with one grader per
assertion: "Opens the <skill> skill" assertions are checked on the Skill tool, every other
assertion by its own judge over the final message. A case passes only when every assertion
holds; the summary also gives the share of assertions that held and names the failed ones.
The agent cannot write files here, so each prompt ends with a note asking for the complete
answer, code included, in the reply.

Use full model ids: in Claude Code 2.1.285 the alias `haiku` is Haiku 4.5, and its cost
estimate for `claude-haiku-5-5` is not reliable (the dollar cap stops runs early). Grasshopper cases need Rhino with Rhino MCP and run only
with `--with-rhino`.

```bash
npm run eval:tasks:claude -- --case shapediver-viewer --runs 2
npm run eval:tasks:claude -- --baseline          # also run every case without the plugin
npm run eval:tasks:claude -- --model claude-haiku-5-5 --judge-model claude-haiku-5-5 --concurrency 4   # cheap round
npm run eval:tasks:claude -- --case viewer-001,router-002 --model claude-haiku-5-5   # several cases
```

Cases run in batches of 8 (`--batch-size`): after each batch the runner prints one line per
case (pass or fail, assertions held, error) and the cost so far, and it stops early when a
batch looks broken (more than half its cases errored, or no assertion could be judged).

The M0 threshold is "not below the `agent-skills` baseline". Measure that baseline once from
the skills as imported, then compare every later run against it:

```bash
git worktree add --detach ../agent-skills-baseline 8051fa1
npm run eval:tasks:claude -- --plugin-dir ../agent-skills-baseline/plugins/shapediver --runs 3
npm run eval:tasks:claude -- --runs 3 --compare evals/results/claude-tasks-<baseline date>.json
git worktree remove ../agent-skills-baseline
```

A result passes only when every requested run finished and each skill reaches at least its
baseline pass rate. Codex has no judge in its CLI, so task quality runs in Claude only.

Writing a case: a realistic user message as `prompt`, what success looks like as
`expected_output`, and specific, checkable `assertions`. Start with two or three cases per
skill, vary style and difficulty, include an edge case, and add a case for every safety rule
a skill states (credentials, approvals, no account access from build skills).
