# evals

Routing evals for the `shapediver` plugin, run per client (M0 plan, WP9). They check that each request reaches the right skill in the real client, with the plugin installed the way users install it.

## Cases

- `routing/cases.json`: `[{ "query", "expected_skill", "kind" }]`. `expected_skill` is a skill name, or `null` for requests that must not trigger any ShapeDiver skill. `kind` is `act`, `build` or another label; `act` and `build` cases form pairs on the same topic.
- `<skill>/eval_queries.json`: `[{ "query", "should_trigger" }]` (agentskills.io format). `true` means the skill must be used; `false` means it must not be.
- `<skill>/evals.json`: task-quality cases for the old runner in `tools/` (see [tools/README.md](tools/README.md)); the routing runners do not read them.

Case ids are `routing-<nnn>-<slug>` and `<skill>-<nnn>-yes|no`; use them with `--case`.

## Running

Evals run locally on a developer machine with the developer's own client logins, before a pull request that changes skills is merged. Paste the Markdown summary into the pull request description. Running them in CI is decided later (it needs model keys in GitHub's secret store).

```bash
npm ci
npm run eval:claude                                  # all cases, Claude Code
npm run eval:codex -- --case embed --limit 1         # one case, Codex CLI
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
| `--json` | Print the JSON summary instead of Markdown |
| `--keep-temp` | Keep the temporary workspace (converted cases, Codex event logs) |
| `--baseline` | Claude only: add the no-plugin baseline arm |

Per client:

- **Claude** (`tools/evals/src/claude.ts`): `claude plugin eval` reads cases only from a relative folder inside the plugin, and eval files must not ship in the package. Each run therefore copies `plugins/shapediver/` to a temporary folder, writes one `case.yaml` per case into its `evals/`, and runs `claude plugin eval` on the copy with one arm (`--ablation none`). The grader is `tool_used` on the Skill tool. The cost cap is Claude's own `--max-cost-usd` (list-price estimate).
- **Codex** (`tools/evals/src/codex.ts`): uses a temporary `CODEX_HOME`, adds this checkout as a marketplace, installs `shapediver@shapediver`, then runs `codex exec --json` per case in an empty, read-only working folder. A skill counts as used when a command reads its `SKILL.md`. Login: `~/.codex/auth.json` is copied into the temporary home when it exists; with a login in the system keychain, set `CODEX_API_KEY`. The cost cap is an estimate from token usage at deliberately high assumed prices.
- **Antigravity** (`tools/evals/src/antigravity.ts`): a stub until a non-interactive `agy` run is verified. Use the manual routing check in [docs/testing/m0-install-matrix.md](../docs/testing/m0-install-matrix.md).

## Thresholds and results

- At least 90% correct triggering per skill and client (correct runs / runs).
- No misrouted `act` or `build` case from `routing/cases.json`.
- A run that hits the cost cap or fails to log in is partial and does not pass.

Each run prints a Markdown summary and writes `evals/results/<client>-<date>.json` (ignored by git). Exit code 0 is pass, 1 is fail, 2 is a partial run or usage error.
