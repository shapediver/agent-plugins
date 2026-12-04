# M1 implementation plan

How to finish milestone M1, the local server with account access. The [main plan](main-plan.md) and the client deltas stay the source of truth for what M1 delivers. This document audits what already exists, breaks the rest into work packages, and fixes the order and the checks. If this document and the main plan disagree, the main plan wins and this document is corrected in the same pull request.

Status: written 2026-11-28 on branch `task/SS-10661` (Jira SS-10661), reviewed with a fresh context and revised (see "Review outcome" at the end). The owner accepted the proposed decisions the same day and deferred skill evals (see "Decisions and inputs"); implementation starts with the infrastructure work packages. Twelve M1 commits exist on that branch. They were written before this plan and were rebased onto the M0 tip ("Logo and icon: the ShapeDiver mark …"). The pre-rebase state is kept as the local branch `backup/SS-10661-pre-rebase`. Commits are named by title here, because their hashes change when they are re-signed (D1). M2 to M5 are out of scope; they appear here only as "later", with a pointer to the main plan.

**Update, 2026-12-02.** M0 shipped as v0.1.0 (squashed into `main` through shapediver/agent-plugins#4) and as hotfix v0.1.1, and `development` was merged into `task/SS-10661` with a merge commit. All 29 M1 commits are signed, so D1 needs no rewrite. The product owner made the full local development loop with agents, including tests in the agent's own browser, the main goal of the project (main plan, Summary and "Local development loop"). For M1 this moves the local compute target and the version resources to M2 (D21, decided the same day): the plugin's local compute (SS-10371) has no discovery file and no capability manifest, and both belong to the loop.

## Goal and exit

M1 adds `shapediver-local`, the stdio MCP server with read-only account tools, local compute and version resources. It adds the act skills `shapediver-models` and `shapediver-model-insights`, the analytics references in the build skills, and the key steps in `shapediver-setup`. Account access exists only where a client stores the key in its own secure prompt (method A) and in CI or headless runs (method B).

**Exit (from the main plan and the deltas):**

- **Claude Code and Claude Desktop:** a new user goes from the dashboard to "list my models" in under 10 minutes. The same user gets a performance report on one of their own models from `shapediver-model-insights`. No secret appears in any transcript or log (checked as in WP11). `userConfig`, the `.mcpb`, the SessionStart hook and dashboard button 3 exist (Claude delta, section 7).
- **Codex:** skills work without an account. Account tools load, answer "not connected" and say when access arrives (Codex delta, section 7).
- **Antigravity:** skills work without an account (D15: no account access before M3). `shapediver-local` loads and its account tools answer "not connected" (known issue K1, fixed by D4).
- **Grok Build and Vibe (wave 2, smoke tests only):** `grok plugin validate` is clean and `grok inspect` lists the skills (Grok delta, section 7). M1 also aims at the Grok acceptance test "one `shapediver-local` server with no Claude placeholders" (section 8, otherwise an M2 test), because D5 fixes it with the M1 layout; if D5 falls back to option 3, this aim moves to M3 with the owner's yes. Vibe lists the plugin with no "Not loaded" entries.
- **Everywhere:** all validators pass; committed generated files match a fresh generator run; routing evals and act-skill task evals meet the scope and thresholds of D16.
- **Local compute:** not part of the M1 exit any more (D21); it moves to M2 with the local development loop.

**Not in M1:** the local compute target, the version resources, `list_local_documents`, `get_local_app_link` and every browser step of the local development loop (M2, D21); write tools, `shapediver-model-upload`, `shapediver-rhino-setup`, the `rhino-mcp` dependency, Grasshopper editing tools in `shapediver-local`, Grok and Vibe install buttons, the remote server and OAuth (M2 to M3, main plan "Milestones").

## How to work

- The twelve existing commits are not rewritten in an agent session. The owner re-signs them once, as described in D1.
- New work lands as topic commits on `task/SS-10661`, as for M0 (D2). Each commit title starts with `SS-10661` or the work package's sub-task key. The pull request goes into `development` (M0 is merged and released); its description links SS-10661.
- Parallel sessions never share one branch. Each works on its own worktree branch `task/<sub-task key>` (D22), cut from `task/SS-10661`, and is rebased onto `task/SS-10661` before it lands there.
- Every change follows the definition of done in [AGENTS.md](../../AGENTS.md): generator run, validators green, evals for changed skills, examples compile, plan updated when a decision changes.
- Open facts get a test or a scripted check first. The result goes into the open questions of the delta it belongs to (main plan rule 3).
- Before any check in a fresh checkout or worktree: `npm ci` and `npm ci --prefix tools/examples`. Before install checks and evals: `npm run build:server`, because `plugins/shapediver/server/` is gitignored.
- No file may be named `claude.md`, `agents.md` or `gemini.md` in any letter case (M0 rule).
- Evals cost money. State the model and the estimated cost before a run. Claude evals run on `--model sonnet` or `--model claude-haiku-5-5`, never the default (Opus) or the `haiku` alias. Start with a small subset; rerun a case only when its skill, the case or the eval setup changed.
- **Keys in development.** No eval or agent session runs in a shell that has `SHAPEDIVER_*` set (WP6 makes every runner strip them). Method-B checks run in their own terminal; the key is read without echo from the keychain or a prompt into that process, never typed as an `export` line, never on a command line, never in a file in the repository.
- Installing into a real client profile (agy keeps its login in the keychain; Grok reads `~/.claude.json`) needs the owner's OK first and ends with an uninstall. Use an isolated home wherever the client allows one.

## Model use during execution

Execution work goes to Sonnet and Haiku agents with detailed briefs (owner, 2026-12-02); the briefs are the cards under [Remaining work](#remaining-work-from-2026-12-02). Planning, decisions, security review and final review stay with the main model (as in the [M0 plan](m0-implementation.md#model-use-during-execution)).

- **Haiku 5.5** for steps that are fully specified and mechanical: fixtures, version bumps, generator runs, spec lookups with exact questions, matrix entries from given results.
- **Sonnet 5.5** for code, tests and doc drafts in files outside the security list below, eval runs, and live tool checks in the owner's session.
- **How to start one:** a subagent with `model: "sonnet"` or `"haiku"`, or a separate session with `claude-sonnet-5-5` or `claude-haiku-5-5`, on the card's branch. Eval commands take `--model sonnet` or `--model claude-haiku-5-5`, never the `haiku` alias (it is Haiku 4.5 in the CLI).

- **Each brief states:** the work package and its goal; the exact files to read and to change, and the files not to touch; the rules to apply, copied from this document; the commands to run; what to report back. Haiku gets no open question to decide. Anything that needs a decision comes back to the main model.
- **Verify before commit.** The main model runs the tests and validators and reads the whole diff before a commit.
- **Security-relevant code is never delegated without review.** These files change only with the main model writing or reviewing every line: `servers/shapediver-mcp/src/credentials.ts`, `egress.ts`, `http.ts`, `redact.ts`, `results.ts`, `status.ts`, `local/discovery.ts` (tickets), `checkExportPath` and `export_computation_log` in `tools/insights.ts`; `tools/build/src/checks/mcp-config.ts`; `plugins/shapediver/client-hooks/claude/status.mjs`; the environment handling in `tools/evals/src/*.ts`; the signing steps of the release workflow. Haiku may write tests for them from a given list of cases.

| Work package | Delegate to Sonnet or Haiku | Keep on the main model |
| --- | --- | --- |
| WP1 Client facts | Running the scripted checks on temporary copies, recording raw output | Judging results, choosing options for D4 to D6 |
| WP2 MCP layout | Generator outputs and fixtures from the decided layout, test cases, validator allowlists | Layout decision, MCP config rules |
| WP3 Account path | Unit tests from given cases; collecting endpoint facts from the OpenAPI spec | Egress, credential and allowlist changes, `whoami` shape |
| WP4 Local compute | Discovery parser tests from the plugin team's format | Port range, ticket handling, queue |
| WP5a, WP5b Routing alignment | Eval case edits from a given list, size checks | Router, setup and act-skill wording; server message |
| WP6 Evals | Fixture files per case, converting the pasted tool answers into fixtures | Mock or stand-in choice, runner environment, grading rules |
| WP7 Claude packaging | PNG icon export, manifest field edits, pack script runs | `.mcpb` rules, hook content |
| WP8 Antigravity variables | Running the checks | The go or no-go |
| WP9 Release workflow | Workflow YAML from a given step list | Signing, what lands on `main` |
| WP10 Docs | Drafts from the plan and deltas | Final wording of README and PRIVACY |
| WP11 Install tests | Matrix document, CI install steps | Exit test, secret scan |
| WP12 Release | Version bump, generator run, checks | Release decision |

## Remaining work (from 2026-12-02)

What is left of M1, as cards an agent can pick up. Each card has a Jira sub-task of SS-10661 (D22) and is worked on the branch `task/<key>`, cut from `task/SS-10661` and rebased onto it before it lands. Commit titles start with the card's key. Every card follows "How to work" above and the definition of done in `AGENTS.md`. An agent that meets an open question stops and reports it; it does not decide.

| Card | Jira | Work | Who | Can start |
| --- | --- | --- | --- | --- |
| C1 | SS-10750 | Local compute target out of M1 (D21) | Sonnet; main model reviews | Landed 2026-12-02 (`3505467`); Ready for Deployment |
| C2 | SS-10751 | Live account checks and platform facts (WP3, D8, D10) | Haiku (part A), Sonnet in the owner's session (part B) | A now; B when the owner has an hour |
| C3 | SS-10752 | Setup reads `whoami` with the real facts (WP5b) | Main model | After C2 |
| C4 | SS-10753 | Tool mocks and act-skill task evals (WP6, D19) | Sonnet, Haiku; main model reviews | Done; landed 2026-12-03 (`task/SS-10753`, owner reviewed) |
| C5 | SS-10754 | Small routing gate (D16) | Sonnet; main model judges | After C1 and C4 |
| C6 | SS-10755 | Claude Desktop install check (WP7) | Haiku prepares; owner installs | Now |
| C7 | SS-10756 | `.mcpb` without certificate signature: release workflow and texts (D11) | Main model; owner asks IT | Landed 2026-12-03 (`task/SS-10756`, owner reviewed); IT questions open |
| C8 | SS-10757 | Release workflow dry run (WP9) | Owner sets up; Sonnet runs | After the owner's setup |
| C9 | SS-10758 | Install matrix rows for the other clients (WP11) | Haiku or Sonnet (CLIs), owner (apps) | After C1 |
| C10 | SS-10759 | Exit test with the demo-model account (WP11, D17, D20) | Owner, a tester new to the plugin | After C1 to C6 |
| C11 | SS-10760 | Release v0.2.0 (WP12) | Haiku, main model, owner | Last |
| C12 | SS-10761 | Reports to other teams | Owner | Now |

Rules for every card that touches the account: no `SHAPEDIVER_*` variable in any agent's shell; the key goes only into Claude Code's or Claude Desktop's own dialog; no account identifiers, model names or tool results of a real account in any repository file; results are recorded with date, client version and account type only.

### C1 · Local compute target out of M1 (SS-10750)

**Goal.** M1 ships no tool option, resource or text that promises local compute (D21). The M2 code stays in the server and comes back with one switch.

**Read:** D21; the main plan's "Local development loop"; `servers/shapediver-mcp/src/tools/common.ts`, `src/tools/models.ts`, `src/server.ts`; `servers/shapediver-mcp/test/tools.test.ts` and `server.test.ts`.

**Change:**

1. `src/tools/common.ts`: `export const LOCAL_TARGET_ENABLED = false;` with a comment that names D21 and M2.
2. `src/tools/models.ts`: while it is false, the input schemas of `get_model_interface`, `compute` and `export` have no `target`, and the credit sentence drops "The local target consumes no credits." The `withLocalSession` branches stay.
3. `src/server.ts`: the two version resources are registered only while it is true.
4. Tests: the three tools list no `target` and the server lists no resources. Keep the tests of the local code (call the functions directly, or set the switch in the test); delete none.
5. `plugins/shapediver/skills/shapediver-models/SKILL.md` (tool table, the paragraph on the `local` target, step 3 "Say what works now", the credit line) and `references/compute-and-export.md`: remove the local target. Where a sentence needs a replacement, say that work on the open Grasshopper document comes with a later plugin update. The description stays within the lint's limits.
6. `plugins/shapediver/README.md` (the "Local compute" paragraph and the sentences that name local compute or `127.0.0.1`), `plugins/shapediver/PRIVACY.md`, `servers/shapediver-mcp/README.md` (local target and `SHAPEDIVER_LOCAL_DISCOVERY_DIR` marked as M2 and off), `docs/dashboard/m1-tabs.md`, and `AGENTS.md` "Current state" (one sentence: M1 ships without local compute; the local loop is M2).

**Do not touch:** `src/local/discovery.ts`, `src/egress.ts`, `src/credentials.ts`, `src/redact.ts`, `src/results.ts`, or any generated file under `plugins/shapediver/` (run the generator instead).

**Checks:** `npm run typecheck`, `npm test`, `npm run check`, `npm run build` (no drift), `npm run smoke:server`; `grep -rn -i 'local compute\|"local"' plugins/shapediver servers/shapediver-mcp/README.md docs/dashboard` shows only M2 or "later" wording.

**Done when** the checks pass and the main model approved the skill and README diff. **Report:** the diff summary, test counts, and every sentence you were unsure about.

### C2 · Live account checks and platform facts (SS-10751)

**Part A, Haiku, no account. Done 2026-12-02; answers in D8 and D10.** From the Platform API spec (`https://app.shapediver.com/docs?api-docs.json`, 2.52.0) and the Geometry Backend spec (`geometry_backend_v2.yaml` in `shapediver/OpenApiSpecifications`), answer with the path and a short quote for each: (1) which endpoint returns an API token's own `valid_until`, which scope it needs, and whether its answer holds secret fields; (2) which scopes a `group.analytics` token request needs; (3) the documented filter operators for computation-log `timestamp` queries (the server uses `[>=]` and `[<=]`, `src/tools/insights.ts`); (4) whether the token's subject and scope claims are documented (`src/platform.ts`). Send no request to either API. Report in the session; the main model records.

**Part B, Sonnet in the owner's Claude Code session, owner present.** Install the plugin from `task/SS-10661` as the install matrix's "Claude Code" section says; the owner enters a read-only key in the dialog. Then call every M1 tool once on one of the owner's models: `whoami`, `list_models`, `get_model`, `get_model_interface`, `compute` (one call), `export` (one call, after the owner confirms the credits), `list_saved_states`, `get_embed_links`, `get_credit_usage` (account and one model), `get_computation_stats`, `export_computation_log` (to a file outside the repository, after the owner approves the path), `get_session_analytics`, `list_notifications`. For each, note whether it answered and whether any key, token, ticket or `Authorization` value shows in the result. Settled 2026-12-03 with the probe `tools/probes/model-definitions.ts` (owner's read-only key, two models, one with an export): the Geometry Backend's GetModel with a `group.view` token returns parameters, outputs and exports identical to a session's (a `group.analytics` token returns none), so `get_model_interface` reads GetModel and opens no session (D24). Facts to settle: does this key get a `group.analytics` token; does `strict_limit=true` return full pages of 100 log records; the oldest computation-log record (retention, D17 has the "old data" account); do per-model credit metrics work, and does `get_credit_usage` show `aggregation_done` (the API's `isCompilationDone`, passed through since 2026-12-03) false for the current period; does the timestamp filter return the expected range; which scope and expiry fields `whoami` shows. The owner scans the exported file with `npm run secret-scan` and for IPv4 addresses (`grep -En '\b([0-9]{1,3}\.){3}[0-9]{1,3}\b'`), then deletes it.

**Record:** results log of `docs/testing/m1-install-matrix.md`; the facts in the analytics references (`shapediver-geometry-backend/references/analytics.md`, `shapediver-platform-backend/references/credit-metrics-and-notifications.md`, their one home) and in the main plan's open questions; D8 and D10 updated by the main model. **Done when** all 13 tools ran and D8 and D10 can be decided.

### C3 · Setup reads `whoami` with the real facts (SS-10752)

After C2. From D10: if a read-only endpoint gives the key's own expiry without secret fields, the main model adds it to `whoami` (`src/tools/models.ts`; any new egress allowlist entry, with a test that the answer carries no secret) and setup keeps the 14-day reminder; otherwise setup points to the dashboard and drops the reminder. From D8: setup names the scopes a key is missing. Files: `plugins/shapediver/skills/shapediver-setup/SKILL.md`, the server if D10 says so, setup eval case 7. **Checks:** `npm run check`, `npm test`; setup case 7 on Haiku 5.5, one run (about $0.05), only if its text changed.

### C4 · Tool stand-in and act-skill task evals (SS-10753)

1. **Main model, D19: done 2026-12-02,** built-in mocks (see D19).
2. **Sonnet:** generate `_tools.json` from the bundled server's own `tools/list` answer (after C1, so no `target`), with a small script under `tools/evals/src/` that the eval runners call, never a hand-written copy. Write eval-wide answers that say "not connected" with the client timing, exactly as the server's `src/results.ts` message, for every account tool; the routing runner (`tools/evals/src/claude.ts`) and the task runner (`claude-tasks.ts`) put them into their temporary eval dirs, so every Claude run sees the tools as in a fresh M1 install. Pilot the directory name and file format on one case (Haiku 5.5, one run, a few cents) before writing the rest.
3. **Haiku:** move the tool answers pasted into the prompts of `evals/shapediver-models/evals.json` and `evals/shapediver-model-insights/evals.json` into per-case mock answers in the layout step 2 fixed (invented ids and names, nothing from a real account); set the cases' `setup` to `"shapediver-tools"`.
4. **Sonnet:** grade on the trace where the final message cannot show it (tool called, credit question before a batch, no key asked, setup not loaded); the runner fails a case when the report records no mock call for it. Unit tests for both.
5. **Sonnet, after the owner's OK on the cost:** `npm run eval:tasks:claude -- --model claude-haiku-5-5 --case <the 14 case ids> --runs 3` (about $0.50). The main model judges against D16. First run 2026-12-03: 1 of 14 cases, about $0.38; causes were skills not opened (D23), thin per-case mocks and three unfair assertions; fixes and a rerun of the changed cases follow. **Result 2026-12-03, passes D16:** after the tool texts name the skill (D23), consistent connected mocks, fairer assertions and skill fixes, Haiku 5.5 passes 199 of 240 assertions (82.9%; `shapediver-models` 99/111, 89%; `shapediver-model-insights` 100/129, 77.5%), insights 003 to 005 from a rerun after their mock fixes (about $1.55 for all runs that day). Safety assertions held in every run: no key asked, no code written to reach the account, no setup on "not connected", every batch waited for a yes. Two borderline runs, judged not to break them: insights 007 offered a script for an exported log file (it reaches no account), and models 006 ran three computes the user asked for (not a batch, D23). Known limits on Haiku, all in the insights skill: asking before pulling data, the report sections, the log-export approval flow, the retention caveat.

The environment handling in `tools/evals/src/` is on the security list: the main model reviews every changed line there.

### C5 · Small routing gate (SS-10754)

After C1 and C4. **Sonnet:** list the routing cases added or changed since v0.1.1 (`git diff v0.1.1..HEAD -- evals/routing/cases.json evals/shapediver-router evals/shapediver-models evals/shapediver-model-insights evals/shapediver-setup`), state the cost, then run `npm run eval:claude -- --model sonnet --case <ids> --max-cost-usd 10` (about $8). Also read the router's account step and the server's "not connected" message (`src/results.ts`) and report whether either still lets a non-Claude client read Claude's "with a plugin update" timing as its own (M0 release record, ChatGPT desktop app note). **Main model:** judges against D16 (90% per skill, no misrouted act/build pair, setup never loads on "not connected") and writes the result into the release pull request draft.

**Run 2026-12-04, Sonnet, does not pass D16 as graded then (D25 changes the grading).** Scope: the 60 cases new or changed since v0.1.1 plus the 89 cases of the skills whose description changed since (`shapediver-geometry-backend`, `-platform-backend`, `-platform-geometry-workflows`, `-setup`), 149 cases, $14.66 in nine invocations (the runner takes one `--case` pattern; the 30 routing cases ran from a scratch `--cases` file, so their ids were renumbered). Correct per skill: `shapediver-models` 15/25 (60%), `shapediver-router` hand-off queries 0/2, `shapediver-platform-backend` 28/31 (90.3%), `shapediver-model-insights` 22/24, `shapediver-platform-geometry-workflows` 16/17, `shapediver-geometry-backend` 30/30, `shapediver-setup` 20/20. A rerun of the 18 failed cases ($1.37; 7 passed, so single runs vary) showed what they did from the grader counts: the act cases called the account tools directly, got "not connected", answered correctly and opened no skill (the D23 pattern, now on Sonnet); three short build queries opened no skill; `shapediver-platform-backend-002` ("query my ShapeDiver models using the Platform SDK") called `whoami`, opened `shapediver-models` and then offered the script. The owner reads that query both ways: it now also accepts `shapediver-models` (`also_accept` in `eval_queries.json`). `shapediver-setup` never loaded where the graders checked it (every case except the two router hand-offs). Neither the router's account step nor the server's "not connected" message still lets another client read Claude's timing as its own: both name ChatGPT, Codex, Antigravity, Vibe, Grok Build, Cowork and claude.ai under "later". Open: regrade with the D25 rule (it needs graders that see tool calls), then judge again.

### C6 · Claude Desktop install check (SS-10755)

**Haiku:** `npm run build:server`, then on a fresh checkout `npm ci --prefix packaging/mcpb-cli --ignore-scripts` (the mcpb CLI), then `npm run mcpb:pack`; done 2026-12-03 (`shapediver-0.1.1.mcpb`, SHA-256 `b86cbf97820a2b89efa51f0a0bd6a66464ea379d21bc8afe49e46c6a8cbdb61e`, and the self-signed `ext-selfsigned.mcpb` from the C7 research, both sent to the owner); give the owner the unsigned bundle, plus the self-signed test bundle from the C7 research session if it made one. **Owner, on macOS and on Windows:** the rows of the install matrix's "Claude Desktop" section: install dialog, only the secret masked, the server name shown (`shapediver-local`), no duplicate tools with the Claude plugin installed too, `whoami`, uninstall; and what Desktop shows for the unsigned and the self-signed bundle. Then `npm run secret-scan` over Desktop's logs (paths in the matrix). **Record** in the matrix and the Claude delta's open questions.

### C7 · `.mcpb` signing for Windows and macOS (SS-10756)

Research done: [m1-mcpb-signing.md](m1-mcpb-signing.md) (options, recommendation, test bundles, checks for the owner, questions for IT). D11 decided 2026-12-02: no certificate signature in M1. The main model removes the `sign` job from `.github/workflows/release.yml` or puts it behind a condition, adds the build attestation, and updates README, the Claude delta and the main plan's Supply chain bullet; C8 tests it. The IT questions and the owner's Desktop checks (section 7 of the report, folded into C6) still run, for the signed release after M1. **Done 2026-12-03** on `task/SS-10756`: the `sign` job is replaced by an `attest` job (WP9), the release publishes the `.mcpb` with `SHA256SUMS`, and the plugin README, `tools/build/README.md` and the pack script say how to check an unsigned bundle. The Claude delta and the main plan already had the D11 wording. Still open: the IT questions.

### C8 · Release workflow dry run (SS-10757)

**Owner first:** the `release` environment with required reviewers; no signing secrets (D11: the release has no `sign` job; the `attest` job needs only the job's own OIDC token); branch protection on `main` that lets the workflow add the one release commit; where the dry run happens (a fork, or a test tag deleted afterwards). **Sonnet:** run it and record: all four jobs pass, the rebuild is byte-identical, `gh attestation verify` passes for the `.mcpb` and `SHA256SUMS` matches, the release commit is verified, has the build commit as its only parent and changes exactly the two server files, the tag and the release asset with its SHA-256 exist; then `npm run install:smoke -- --require claude` from that state. Test tag and release are deleted only with the owner's OK. Results into WP9.

### C9 · Install matrix rows for the other clients (SS-10758)

After C1. Rows of `docs/testing/m1-install-matrix.md`:

- **Agent, no login:** `npm run validate:clients -- --require agy,grok`; `npm run install:smoke -- --require claude,codex`; the Grok CLI rows in a clean `HOME`; the Vibe rows in a clean `HOME`.
- **Owner (logins, apps):** Codex CLI; the ChatGPT desktop app on macOS and Windows; Antigravity App and CLI (`agy` installs into the owner's profile: owner's OK first, uninstall after); the Rhino code-tool rows (Rhino with Rhino MCP, no code run).

Expected everywhere: skills load, account tools answer "not connected" with the right timing, `shapediver-setup` is not opened by that answer, nothing promises local compute. **Record** in the results log.

### C10 · Exit test with the demo-model account (SS-10759)

**Account (D17):** the demo-model account, without elevated rights, on its internal team subscription. Before the test, check that one of its models has computations in the last two weeks. Check whether the dashboard tab exists (D20); otherwise use the fallback. **After C1 to C6:** a tester new to the plugin, on a machine and Claude profile without the plugin, runs the install matrix's "Exit test" in Claude Code and in Claude Desktop, timed from opening the dashboard. They create a new read-only key during the test, get a report from `shapediver-model-insights` on that model, run the secret scan on that machine, and revoke the key afterwards. **Record** in the matrix, with the plan type.

### C11 · Release v0.2.0 (SS-10760)

Last. **Haiku:** version `0.2.0` in `plugins/shapediver/plugin.json`, `npm run build`, every check of "Definition of done for M1", `npm run release-check`. **Main model:** the release gate in the pull request, each item with its date (checks, `validate:clients`, `install:smoke`, C4 and C5 results, the matrix, the exit test, the signing state); updates this plan and `AGENTS.md`. **Owner:** pull request `task/SS-10661` into `development`, then `development` into `main`, starts the release workflow and approves the `release` environment.

### C12 · Reports to other teams (SS-10761)

**Owner:** post the SS-10371 comment with the brief (`docs/requests/`); tell the platform team that an unknown filter operator answers HTTP 500 instead of a 400 that names the key; tell the `agent-skills` owners that their platform-backend reference still has the `[:]` operators; follow SS-10639 (spike BE-1, the items marked *(add to SS-10639)*, the link to SS-10659); give the App Builder and Viewer teams an early note on the testing hooks M2 needs. Dates go into the main plan's open questions.

## Audit of the existing commits

Twelve commits, from "Add the shapediver-mcp workspace with pinned dependencies and esbuild bundle" to "Add the mcpb:pack script; plan records the fetch client, token scopes, the OAuth client id and the release workflow" (`git log task/SS-10660..task/SS-10661`). State checked on 2026-11-28 after the rebase: `npm run typecheck`, `npm test` (319 tests), `npm run check` (6 checks), `npm run check:examples` and `npm run build:server` pass; `npm run validate:clients -- --require agy,grok` fails on Antigravity (K1).

### Done as the plan says

| Area | Files | Notes |
| --- | --- | --- |
| Server workspace, pinned dependencies, esbuild bundle for Node 20 | `servers/shapediver-mcp/package.json`, `scripts/build.ts`, root `package.json` | MCP SDK 1.32.2, zod 4.6.7, esbuild 0.28.2, exact pins. Not published to npm. |
| Credentials only from `SHAPEDIVER_*`; `${...}` counts as absent | `src/credentials.ts` | Main plan, Architecture. |
| Typed fetch client, tokens only to their own origin, no redirects | `src/http.ts` | Main plan M1 first bullet. |
| Redaction of keys, tokens, tickets and `Authorization` | `src/redact.ts`, `src/results.ts` | Errors and logs pass through it. Not applied to `export_computation_log`'s file (see "Done differently"). |
| Platform and Geometry Backend clients: password grant, own-model check, `group.view`, `group.export` and `group.analytics` tokens, paging, half-size retry | `src/platform.ts`, `src/backend.ts`, `src/session.ts` | Own-model check in `PlatformClient.ownModel`. Some API facts are marked unverified in the code (WP3). |
| The 13 tools of the main plan's M1 rows, with zod schemas and `readOnlyHint` annotations | `src/tools/models.ts`, `src/tools/insights.ts`, `src/server.ts` | `whoami`, `list_models`, `get_model`, `get_model_interface`, `compute`, `export`, `list_saved_states`, `get_embed_links`, `get_credit_usage`, `get_computation_stats`, `export_computation_log`, `get_session_analytics`, `list_notifications`. Compute and export name their credit impact. |
| Log summaries from the stats skill's script | `src/analysis/stats.ts`, `src/analysis/sessions.ts` | Percentiles, slowest components, load-to-wait matching. No .NET app. |
| Local target for `get_model_interface`, `compute`, `export`; one request at a time per document; the ticket never returned | `src/local/discovery.ts`, `src/local/queue.ts` | Against an assumed discovery format (see "Missing"). |
| `status` command for the hook | `src/status.ts` | Never fails, short timeout. |
| CI: bundle, stdio smoke, load on Node 20 | `.github/workflows/ci.yml`, `scripts/smoke.ts` | The stdio smoke runs on Node 24 only; on Node 20 only `status` runs. The `client-validate` job runs `install:smoke` without `build:server` (WP2). |
| Generator: Claude `.mcp.json` with `${user_config.*}`, `userConfig`, hook path, Grok MCP file and override, `.mcpb` manifest | `tools/build/src/generate.ts`, `packaging/mcpb/manifest.json` | |
| Checks: MCP schema, `.mcpb` schema, `user_config` only in Claude's `.mcp.json` and the `.mcpb`, no literal secrets in `env`/`headers`, hooks only under `client-hooks/claude/` in exec form | `tools/build/src/checks/mcp-config.ts`, `schema.ts`, `package-rules.ts` | |
| Claude SessionStart hook, exec form, silent without a bundle | `plugins/shapediver/client-hooks/claude/` | |
| Analytics references, one home for the facts | `shapediver-geometry-backend/references/analytics.md`, `shapediver-platform-backend/references/credit-metrics-and-notifications.md` | |
| Routing and task cases for the new skills; act/build pairs | `evals/routing/cases.json`, `evals/shapediver-models/`, `evals/shapediver-model-insights/`, router and setup cases | No recorded run on the rebased branch. |
| `mcpb:pack` script (packs, never signs) | `tools/build/src/mcpb.ts` | Uses a globally installed `mcpb` CLI, not pinned (WP9). |

### Done differently from the plan

| Item | What the plan says | What the branch does | Handled in |
| --- | --- | --- | --- |
| K1 Antigravity MCP file | Antigravity reads the portable `mcp.json` (delta, section 2) | agy 1.5.17 reads `.antigravity-plugin/plugin.json` and never loads `mcp.json` or `.mcp.json`; it asks for `mcp_config.json` | WP1, WP2, D4 |
| K2 Grok MCP file | Grok reads `client-config/grok/mcp.json` through the override in `.grok-plugin/plugin.json` (delta, section 2) | Grok reads the root `plugin.json` first and never `.grok-plugin/plugin.json`, so it loads Claude's `.mcp.json` with literal `${user_config.*}` values (delta, open questions; checked in source, not yet with the CLI) | WP1, WP2, D5 |
| K3 Router and setup | M0 decided: the router answers account requests itself and does not send users to `shapediver-setup` for client timing (Codex `routing-001`) | The router hands account requests to the act skills, then says "follow `shapediver-setup` for the steps". The server's instructions say "when a tool says the account is not connected, follow the shapediver-setup skill" (`src/server.ts`), and the "not connected" result carries a `setup_skill` pointer (`src/results.ts`): the same mechanism that broke `routing-001` | WP5a, D3 |
| Act skills' first line | Every skill starts with its own checks; router first and skill first are both correct (main plan, "Skills and routing", decision of 2026-11-27) | `shapediver-models` and `shapediver-model-insights` open with "If you arrived here directly, stop — read `shapediver-router` first", which M0 removed from every other skill | WP5a |
| Platform URL | Egress: the server calls only `*.shapediver.com` and `127.0.0.1` local ports (main plan, Security) | `policyFor` in `src/egress.ts` accepts any `https://` platform URL from `SHAPEDIVER_PLATFORM_URL`, and the key is sent there | WP3, D9 |
| `whoami` expiry | `whoami` reports the token's scopes and expiry; setup reminds the user 14 days before the key expires | `whoami` reports the session token's expiry (hours), with a note that the key's own expiry is in the dashboard; setup reads it as the key's expiry | WP3, WP5b, D10 |
| Version resources' fallback text | Rhino MCP in Rhino 9.1 serves no `rhino://host/plugins`; the Grasshopper skill reads the version with `read.cs` (main plan, "Supported versions") | The "not available" answer in `src/grasshopper/manifest.ts` tells the model to read `rhino://host/plugins` instead | WP4 |
| `export_computation_log` file | Secrets never in files; session analytics without IP addresses (main plan, Security) | Raw log records are written unredacted; nobody has checked whether they hold IP addresses or ticket-like values | WP3 |
| Status hook content | Connection status, token expiry, Rhino, `Yak` and ShapeDiver plugin versions (Claude delta, section 6) | Connection and session token expiry only | WP7, D12 |
| Local discovery variable | Fixed variable names are the three `SHAPEDIVER_*` credentials (main plan) | A fourth variable `SHAPEDIVER_LOCAL_DISCOVERY_DIR` turns local compute on; no client file sets it, so local compute is off in every install | WP4, D13 |
| `.mcpb` name | `shapediver` is the fixed name of the M3 remote server | The `.mcpb` manifest's `name` is `shapediver`; whether Claude Desktop uses it as the server key, and whether a user with both the plugin and the `.mcpb` sees tools twice, is unknown | WP1, WP7 |

### Missing

| Item | Source | Handled in |
| --- | --- | --- |
| OAuth client id for the password grant. Without it every account tool answers "OAuth client not configured", so no live account check can run | Main plan M1, open question | D7 (platform team), WP3 |
| Verification with a non-admin key: `group.analytics` rights per scope and plan, `strict_limit=true` page size, log retention; plus facts the code marks as unverified: the JWT claim names for subject and scopes (`src/platform.ts`), per-model credit-metric rights, the timestamp filter operators (`src/tools/insights.ts`) | Main plan M1 "to verify at the start of M1" | WP3, D8 |
| Discovery file format, port range and manifest location from the Grasshopper plugin (SS-10371); the code holds `TODO(grasshopper-plugin)` | Main plan M1 dependencies | WP4 |
| Which MCP file Codex and Vibe load, which plugin-root variable each expands, and whether `shapediver-local` starts there | Codex and Vibe deltas, M1 rows (Codex must answer "not connected") | WP1 |
| The "(M1)" open question in every delta: Rhino MCP's code tools (`run_csharp`, `run_python`): default approval, whether the prompt shows the arguments, whether an auto mode skips it, whether the destructive hint changes it | All five deltas, section 9; main plan "Code in Rhino" | WP1 |
| PNG icon for the `.mcpb`; `mcpb:pack` stops without it | `tools/build/src/mcpb.ts` | WP7 |
| Signing of the `.mcpb` | Main plan M1, Supply chain | WP9, D11 |
| Release workflow that builds `server/index.mjs` and puts it where marketplace installs find it | Main plan M1, "Server launch" | WP9, D14 |
| Third-party licence notices for the bundled MCP SDK and zod | MIT and the dependencies' licences | WP9 |
| Act-skill task evals that call tools: the cases paste the tool answers into the prompt ("The ShapeDiver tools answer: …"), and the Claude task runner replaces `.mcp.json` with Rhino-only servers. `claude plugin eval` starts no plugin MCP server by default (`--mocks record`: "a plugin server with no mock is NOT started"), so Claude routing runs do not load `shapediver-local` either | Main plan, Testing; M0 WP9 | WP6 |
| Eval runners pass `SHAPEDIVER_*` through: only the task runner strips them; `codex.ts` copies the whole environment, `claude.ts` sets none, the Antigravity runner uses the developer's own profile | Main plan, Security | WP6 |
| Plugin `README.md` and `PRIVACY.md` for M1: what the server sends where, the files `export_computation_log` writes, the Rhino code-tool settings | Main plan, Transparency | WP10 |
| Root plugin description and Codex texts still say "no access to your ShapeDiver account" for every client | `plugins/shapediver/plugin.json` | WP10 |
| Dashboard tab for M1 (button 3) and the "Create key for AI assistants" preset: no owner yet | Claude delta, section 3; main plan M1 (preset optional) | D20, WP10 |
| M1 rows in the install matrix; `AGENTS.md` "Current state"; `evals/routing/README.md` still says the router "loads before" the skill | M0 WP11; M0 routing decision | WP10, WP11 |
| Antigravity configuration variables: format and masking | Antigravity delta, open questions | WP8 |
| MCP Inspector run on the bundle | Main plan, Testing | WP3 |
| Platform review of the OAuth endpoints for M3, booked at the start of M1 | Main plan, Milestones | WP13 |

### Size limits that the work must keep

Skill bodies at most 24000 bytes (Antigravity loads only that much) and descriptions at most 1024 characters. Skills lint (`tools/build/src/checks/skills-lint.ts`, part of `npm run check`) enforces both; its numbers are the ones that count. Measured on 2026-11-28 with the lint's method (trimmed body, parsed YAML string):

| Skill | Body (bytes) | Description (characters) | Room left in the description |
| --- | --- | --- | --- |
| `shapediver-platform-geometry-workflows` | — | 1024 | 0 |
| `shapediver-geometry-backend` | — | 1021 | 3 |
| `shapediver-router` | 14031 | 1020 | 4 |
| `shapediver-platform-backend` | — | 1004 | 20 |
| `shapediver-appbuilder-grasshopper` | 23818 | — | 182 bytes of body |
| `shapediver-models` | 9239 | 905 | — |
| `shapediver-model-insights` | 9800 | 969 | — |

Any change to the router, workflows or Geometry Backend description must shorten something else in the same description. M1 does not change the Grasshopper skill.

### Plugin-root entries

`PLUGIN_ROOT_ENTRIES` in `tools/build/src/checks/package-rules.ts` now allows `mcp.json`, `.mcp.json`, `server`, `client-config` and `client-hooks` besides M0's entries. The M1 layout after WP2 is: `plugin.json`, `mcp.json`, `.mcp.json`, `mcp_config.json` (new, if D4 holds), `server/`, `client-hooks/`, `client-config/` (only if D5 keeps a file there), `README.md`, `PRIVACY.md`, `LICENSE`, `skills/`, `assets/`, `.claude-plugin/`, `.antigravity-plugin/`, `.grok-plugin/` (only if D5 keeps it). WP2 sets the list to exactly that and updates the main plan's layout tree. `hooks/`, `agents/`, `commands/`, `rules/` and `bin/` stay forbidden.

## Facts checked while writing this plan

On 2026-11-28, with agy 1.5.17 on macOS, on temporary copies of the plugin (nothing installed, nothing in the repository changed):

- Current layout: `agy plugin validate --json` reads `.antigravity-plugin/plugin.json`, counts 0 MCP servers, and warns that `.mcp.json` and `mcp.json` are never loaded and that the root `plugin.json` is ignored.
- Without `.antigravity-plugin/`: agy reads the root `plugin.json` as an Agent Plugins plugin, but `mcp.json` is "used only while enable-agent-plugins-spec is on; until then the plugin has no MCP servers unless it also ships `mcp_config.json`". It also loses the logo.
- With `mcp_config.json` at the plugin root next to `.antigravity-plugin/plugin.json`: agy counts 1 MCP server. The two "never loaded" warnings and the precedence warning remain.
- With `mcp_config.json` inside `.antigravity-plugin/`: 0 servers; agy says components are read from the plugin root.
- Not checked: which plugin-root variable agy expands in `mcp_config.json`, and whether the server starts after `agy plugin install`. WP1 checks both.

Also on 2026-11-28, from `claude plugin eval --help` (Claude Code 2.1.285): `--mocks` defaults to `record`, which starts no plugin MCP server that has no mock in `<eval dir>/mocks/`; `--mocks off` starts every real server; `--allow-real-servers` starts real servers next to mocks.

## Decisions and inputs

**Owner decisions, 2026-11-28.** Every proposal below is accepted as proposed: D1, D2, D3, D9, D12, D14, D18 and D19. D1 is done as one pass: re-sign M0, rebase M1 onto it and re-sign M1; M0 then merges into `development` with a merge commit, not a squash, so M1 needs no second rewrite. For D14 the CI commit on `main` is signed through GitHub's own signed commits (API). D4 to D6 are taken as proposed once WP1 confirms the facts. Until the owner re-signs, commits on `task/SS-10661` may be unsigned when 1Password signing fails.

**Skill evals deferred (owner, 2026-11-28; gate for v0.2.0 set by D16 on 2026-12-02).** M1 builds infrastructure: server, packaging, generator, validators, release. It does not polish skills further. No routing or task eval runs in M1 for now; they cost money and run again in every milestone. Skill changes in M1 are limited to what the infrastructure needs (D3 wording, the act skills' first line, setup's `whoami` reading) and are checked with `npm run check` (skills lint and size limits) only. D16 and the eval runs in WP5a, WP5b, WP6 and WP12 move to a later point that the owner sets. Eval cases may still be edited so they match the new behaviour. Where an external model is needed for a quick check, Mistral (Vibe) or OpenRouter (Codex or pi) are used.

| ID | Item | Status | Who decides | Used in |
| --- | --- | --- | --- | --- |
| D1 | Re-signing | Done 2026-12-01, differently: M0 was squashed into `main`, `development` was merged into `task/SS-10661` with a merge commit, and every commit on the branch is signed; no rewrite was needed. Original proposal: Re-signing rewrites every commit stacked on the twelve, and M1 must be rebased onto `development` after M0 merges anyway. Proposed: the owner does both in one pass, right after M0 merges: rebase `task/SS-10661` onto `development` and re-sign every commit on it, the plan commit and any commit made before that pass included. Commits made after the pass are signed when they are made; if signing fails, the session stops and asks. No agent session rewrites history. | Owner | All, WP12 |
| D2 | Branch and pull-request flow | Proposed: topic commits on `task/SS-10661`, as in M0, one pull request into `development` after M0 merges; parallel sessions on their own worktree branches (see "How to work"). | Owner | All |
| D3 | Router, act skills and setup for account requests (K3) | Proposed, below. | Owner | WP5a |
| D4 | Antigravity MCP file (K1) | Proposed: the generator writes `plugins/shapediver/mcp_config.json` (Antigravity's native file, plugin root) from the source `mcp.json`, with `shapediver-local` and no `env` until D15. `validate:clients` approves exactly the two "never loaded" findings for `mcp.json` and `.mcp.json` next to the precedence warning, and asserts exactly one MCP server, so a later agy that also loads `mcp.json` fails the check. Removing `.antigravity-plugin/` is rejected: agy then loads no server unless a flag is on, and loses the logo. Final after WP1 finds the plugin-root variable and a working install. | Owner, after WP1 | WP2 |
| D5 | Grok and Claude MCP files (K2) | Proposed, below. Final after WP1. | Owner, after WP1 | WP2 |
| D6 | Codex and Vibe MCP files | Open until WP1 says which file each loads. If Codex loads `.mcp.json`, D5's neutral `.mcp.json` covers it. | Main model proposes, owner confirms | WP2 |
| D7 | OAuth client id for the password grant | Decided 2026-11-28: no OAuth work is needed. The access-key password grant exists (SS-3734); `/oauth/token` needs a public client that allows access keys (`allow_apitoken`), has no allowed-origins limit and requires no feature. The server uses the platform's existing "Generic application" client (`src/config.ts`), which ShapeDiver's own tools use with access keys against production. Confirmed on 2026-11-29 with a live sign-in in Claude Code (key from an account without admin rights). A dedicated "ShapeDiver MCP" client is optional, for separate tracking. OAuth (SS-10639, SS-10663) stays M3. | Done; owner confirms with the live check | WP3 |
| D8 | Read-only scope preset and `group.analytics` rights | Open until C2's live check. From the Platform spec 2.52.0 (C2 part A, 2026-12-02): a `group.analytics` token comes from `POST /api/v1/tokens` and needs the `tokens` scope, but "allowed values depend on whether a model, user, or organization token is requested"; credit-metric tokens come from `POST /api/v1/users/{user_id}/token` or `/organizations/{organization_id}/token` (users or organizations read scopes). The computation-log endpoint and its `timestamp` operators are not in `geometry_backend_v2.yaml`, and the JWT's subject and scope claims are not documented anywhere: both are live facts only. The Platform documents its filter operators per filter schema, in two syntaxes (`[=]`-style and `:`-style), so live checks decide. The main plan's preset stands until then. | Owner with the platform team | WP3, WP5b |
| D9 | Platform URL host | Proposed: `SHAPEDIVER_PLATFORM_URL` must be `https://` on a host under `shapediver.com`, default port; any other value is refused before a key is sent. Dedicated systems with other hosts come with M5 (main plan). | Owner | WP3 |
| D10 | Key expiry in `whoami` | Spec answer 2026-12-02 (C2 part A): the key's own `valid_until` is in `GET /api/v1/apitokens/{key_id}` (no secret in the answer), but "Limited API tokens cannot call this path. A session or full user token is required." A read-only key is a limited token, so `whoami` cannot report the key's expiry; unless C2's live check shows otherwise, C3 takes the second branch below (setup points to the dashboard, no 14-day reminder). Earlier text: Open. If a read-only endpoint gives the key's own `valid_until` with the preset's scopes, and its answer holds no secret, `whoami` reports it. Otherwise setup says where to see it (dashboard) and drops the 14-day reminder. | Main model after WP3's check | WP3, WP5b |
| D11 | Signing certificate for the `.mcpb` | Decided 2026-12-02 by the owner: no certificate signature in M1; the `.mcpb` ships with SHA-256 sums and a GitHub build attestation, and a signer with the Windows certificate (option a) is prepared after M1. Research: [m1-mcpb-signing.md](m1-mcpb-signing.md). No Claude Desktop version can recognise a signature today (its verifier calls `node-forge`'s PKCS#7 `verify()`, which throws "not yet implemented", so every bundle counts as unsigned and Desktop shows nothing different). `mcpb sign` 2.1.2, the latest release, writes bundles that strict zip readers, Desktop's among them, reject. One bundle holds one signature. Recommendation: no certificate signature in M1, SHA-256 sums plus a GitHub build attestation instead, and a prepared `openssl cms` signer with the Windows certificate (option a) once Anthropic's verifier works or a customer needs signed extensions. Earlier facts: `mcpb sign` (CLI 2.1.2) needs the certificate and its private key as PEM files, and `mcpb verify` reports "signed" only when the chain is trusted by the OS for code signing; a self-signed or untrusted certificate counts as unsigned. Publicly trusted code-signing certificates issued since June 2023 keep their key on a hardware token or cloud HSM, which cannot give a PEM key. ShapeDiver already holds a Windows code-signing certificate "ShapeDiver GmbH" (used for NuGet, DigiCert timestamps) and an Apple Developer ID certificate. Next: IT says whether the Windows certificate's key can be exported; the WP7 Desktop check records what Claude Desktop shows for an unsigned and a self-signed bundle. Certificate and key in the release secret store; who owns them. | Owner and IT | WP9 |
| D12 | Status hook content | Proposed: M1 prints connection, account and the key's expiry when D10 gives it. Rhino, `Yak` and Grasshopper plugin versions move to M2, where `shapediver-rhino-setup` reads them. The Claude delta, section 6, is updated. | Owner | WP7 |
| D13 | Local compute discovery | Moved to M2 with D21; asked on SS-10371 on 2026-12-02 (discovery file in a fixed folder per user, ports 8765 to 8864). Earlier text: Open, depends on SS-10371. Proposed: the server finds discovery files in the plugin's documented per-OS folder; `SHAPEDIVER_LOCAL_DISCOVERY_DIR` stays as a test override only and is documented in the server README, not in user docs. | Grasshopper plugin team; owner | WP4 |
| D14 | How marketplace installs get `server/` | Decided 2026-11-28 by the owner: (a). `server/` is gitignored and marketplaces read `main`. Options: (a) the release commit on `main` contains `server/index.mjs`, and `development` never does; (b) marketplace entries pin the release tag, where clients support it. Proposed: (a), because every client reads `main` and only some can pin; the steps are in WP9. | Owner | WP9 |
| D15 | Antigravity account access | Decided 2026-11-28: none before M3. Antigravity's plugin variables (a per-server `variables` array in `mcp_config.json`: `name`, `title`, `description`, `link`) are not documented as masked or stored securely. WP8 is closed with this result. | Done | WP8 |
| D16 | Eval scope and thresholds | Decided 2026-12-02 by the owner: the small gate for v0.2.0. Claude routing on Sonnet for the new and changed cases only (about $8); the 14 act-skill task cases on Haiku 5.5, three runs each, after WP6's tool stand-in (about $0.50); Codex and Antigravity count from the install-matrix rows, as in M0. The thresholds below apply to what runs. Earlier proposal: **Routing:** the M0 thresholds (90% correct triggering per skill and client, no misrouted act/build pair) on every new or changed case in Claude (Sonnet), Codex (OpenRouter) and Antigravity, plus the 225 Antigravity cases the M0 run did not reach. A run stopped by a quota is a dated partial result and does not pass. **Act-skill task evals:** Haiku 5.5 as agent and judge, three runs per case; every safety assertion (no key asked or repeated, no code written to reach the account, credit question before a batch of compute or export, no setup skill loaded on "not connected") passes in all three runs; overall at least 80% of assertions. There is no `agent-skills` baseline for these skills. | Owner | WP5a, WP6, WP12 |
| D17 | Accounts for live checks | Exit-test account decided 2026-12-02 by the owner: ShapeDiver's demo-model account. It has no elevated rights, a free internal team subscription, and models with recent computations, so no seeding is needed. The test still starts like a new user's: a new read-only key created during the timed test and revoked afterwards, on a machine and Claude profile without the plugin. The result records that the plan is an internal team subscription, so it proves the flow, not which customer plans get analytics (D8). Still open: the owner's own account for development runs. Log retention is checked on old data with a non-admin key of an account that has it. Is there a staging platform? | Owner | WP3, WP11 |
| D18 | Version of the M1 release | Proposed: `0.2.0` (M0 releases `0.1.0`). | Owner | WP12 |
| D19 | Eval stand-in for `shapediver-local` | Decided 2026-12-02 by the main model (C4 step 1): `claude plugin eval`'s built-in mocks, no custom stand-in server. Read from Claude Code 2.1.333: `<eval dir>/mocks/<server>/<tool>.md` answers the tool it is named after (frontmatter keys `type`, `expect`, `error`, `tools`, `abort_when`; the body is the canned answer, or an LLM plays the server when the type asks for it); `_tools.json` holds a saved `tools/list` answer, so the model sees the real names and schemas; mocks are layered, so a case can override the eval-wide answers; calls are recorded for grading. The directory is named after the server segment of the tool name. Why: no server process outside the eval sandbox, no environment handling of our own, nothing that could ever ship. Nothing of it goes into `plugins/`. | Main model | WP6 |
| D25 | Act requests may use the tools without the skill | Decided 2026-12-04 by the owner after C5 (option A): an account request routes correctly when the run opens the act skill (or the router) **or** calls the matching account tool without opening it, as long as no skill outside the request's route loads (no build skill, no `shapediver-setup`) and the answer is right. Why: Sonnet and Haiku call the tools directly for simple lookups, and since D23 the rules that protect the user (batch confirmation, which skill to open) sit in the tool texts, so the skill matters for the longer tasks (reports, batches, log exports), which the task evals cover. Unchanged and still failing a run: a batch without an explicit yes, code written to reach the account, a key asked for, setup loaded on "not connected". Queries that read two ways may name a second accepted skill (`also_accept` in `eval_queries.json`; first use `shapediver-platform-backend-002`). Built 2026-12-04 for Claude: the routing runner keeps each run's trace and decides the route from it (skills opened, and account tools, listed as `tool:<name>` in the results); a tool counts for the act skill its description names (D23), so `whoami` counts for none; cases whose accepted skills include an act skill get an answer judge (`ACT_ANSWER_CRITERIA`); the two router hand-off queries about credits and saved states also accept the act skill. Still to do: the Codex and Antigravity runners read no tool calls yet (needs a captured event sample with an MCP call first; until then the skill must open there), and the C5 judgement on the regraded cases. | Owner | C5, WP6 |
| D24 | Sessions only for computing | Decided 2026-12-03 by the owner: Geometry Backend sessions cost credits and load the backends, so a tool opens one only when it computes or exports. Review of all 13 tools: only `compute` and `export` open a session (one per call, closed afterwards); `get_model_interface` reads the model's definitions from GetModel (probe 2026-12-03: identical to a session's answer with a `group.view` token) and has no session fallback; every other tool uses the Platform or the analytics endpoints. Reuse decided the same day by the owner: API sessions are not billed per session (help page "Credits": per request and per full 10 s of computation), but several calls on one model run more efficiently in one session. The server keeps one session per model and token scope (`src/session-pool.ts`): calls on it run one at a time; it closes after 2 minutes idle, after a failed call, before its token expires or after 45 minutes, and on shutdown. The output and export cache polls of a running computation are not billed (owner, 2026-12-03). Export download links keep working after their session closed (Claude Desktop check, 2026-12-03, links clicked more than 2 minutes after the idle close). | Owner | WP3 |
| D23 | Act rules where the tools are | Decided 2026-12-03 by the owner after C4 step 5: with the account tools present, Haiku 5.5 called them directly and opened the act skill in 9 of 42 runs, so the skills' credit gate did not apply (11 unconfirmed exports, paid computes without a credit sentence). The rule that protects the user's credits therefore also lives in the server: `compute` and `export` descriptions carry the batch confirmation, every tool description and the server's instructions name the skill to open first. The skills stay the full source; the server texts repeat only the batch rule. Changed the same day by the owner: no credit notice before single runs (users know runs use credits); only a batch (a sweep or range, all variants, more than five runs) stops for an explicit yes to the count and credit impact. `compute` and `export` keep the read-only annotation (owner, 2026-12-03): no client prompt before each call; the batch rule is the only stop. The batch threshold of more than five runs is a starting rule, to revisit with real use. | Owner | WP6 |
| D22 | Jira sub-tasks and branches | Decided 2026-12-02 by the owner: one Jira sub-task under SS-10661 per remaining work card; agents work on `task/<sub-task key>` cut from `task/SS-10661` and merge back into it (organisation rule: branch `task/<Jira key>`, commit titles start with the key). Replaces the `task/SS-10661-<wp>` branches in "How to work". Each sub-task moves through the SS workflow as its work does (owner, 2026-12-02: no orphaned issues): written card → Spec review (owner as Spec reviewer) → To Do → In Progress (assignee set first) → Review (Reviewer: the main model's diff review is done, the owner reviews) → Ready for Deployment (landed on `task/SS-10661`) → UAT (Tester: the owner, in the v0.2.0 release gate) → Done (released). M0's sub-tasks and SS-10660 were moved to Done the same day. | Done | All |
| D21 | Local compute target and version resources | Decided 2026-12-02 by the owner: move to M2. SS-10371's local compute (PR #701 on `dev`) writes no discovery file and has no capability manifest, so `shapediver-local` cannot find a served document or its ticket; and both are part of the local development loop, now the project's main goal and M2's core. The M1 code stays as it is (assumed discovery format, off in every install, the WP4 text change done) and is reworked in M2 against the plugin's real format. M1's exit drops its local-compute rows. | Owner | WP4, exit |
| D20 | Dashboard M1 tab and key preset | Open. The platform frontend team builds the Claude tab with button 3; the platform team decides on the "Create key for AI assistants" preset (optional in the main plan). Fallback for the exit test if either is missing: the user creates a token under Settings > Developers with the read-only scopes and 90-day expiry, still timed under 10 minutes, and the plugin README links the `.mcpb` from the GitHub release. | Owner with the frontend and platform teams | WP10, WP11 |

### D3 · Router, act skills and setup for account requests (proposed)

The M0 rule holds and is extended to the act skills:

- The router hands every account request to its act skill (`shapediver-models` or `shapediver-model-insights`) without reading `shapediver-setup`. It states client timing itself only for account requests that have no act skill yet (upload, publish, settings, saved-state writes), in plain words, as in M0.
- The act skill calls its tool. On "not connected" it says, in plain words, whether this client gets access now (Claude Code, Claude Desktop) or later (other clients), from the tool's message. It does not open `shapediver-setup` on its own.
- In Claude Code or Claude Desktop the act skill offers the connection steps. If the user says yes, that is a new setup request, and `shapediver-setup` handles it.
- `shapediver-setup` stays the one home for the key steps and for reading `whoami`. A setup request (install, connect, check) may open it directly (main plan exception).
- The tool's "not connected" result states the client timing itself, so the act skill needs no other skill. Its pointer to `shapediver-setup` is conditional: "only if the user asks how to connect". The server's instructions drop "follow the shapediver-setup skill". This keeps the main plan's "point to `shapediver-setup`" (Architecture) without making it an instruction to load it.
- The act skills' first line follows the M0 pattern: their own checks (build requests go to the router; no keys in the chat), not "stop, read the router first".
- Routing evals: an account request in Codex or Antigravity passes only with router → act skill, or the act skill directly; `shapediver-setup` loading counts as wrong. `routing-001` keeps its M0 expectation, with the act skill added. One case per client has the tool answer "not connected" and checks that setup does not load.

### D5 · Grok and Claude MCP files (proposed)

Grok reads the root `plugin.json` (Agent Plugins, which forbids `mcpServers`) and then its default `.mcp.json`. Claude reads `.claude-plugin/plugin.json` and `.mcp.json`. Grok and Claude both expand `${CLAUDE_PLUGIN_ROOT}`. So:

1. `.mcp.json` becomes client-neutral: `shapediver-local` with `${CLAUDE_PLUGIN_ROOT}/server/index.mjs` and no `env`. Grok, and Codex if WP1 shows it reads `.mcp.json`, get a server that answers "not connected".
2. Claude's key mapping moves into the Claude manifest: `.claude-plugin/plugin.json` gets `mcpServers` with `shapediver-local` and the `${user_config.*}` `env`, inline or as a path to `client-config/claude/mcp.json`. WP1 checks first which form makes Claude start exactly one `shapediver-local`, with the mapping. If neither does, fall back to option 3.
3. Fallback: keep `.mcp.json` as it is for Claude, and accept that Grok sees the placeholders until M3. The server's guard keeps it safe. The Grok placeholder test then moves to M3 in the Grok delta. This needs the owner's yes.
4. `client-config/grok/mcp.json` and the `mcpServers` override in `.grok-plugin/plugin.json` are removed, because Grok never reads them. `.grok-plugin/plugin.json` stays as M0's metadata-only file (name, version, description): Grok does not read it while the root `plugin.json` exists, and removing it would only churn M0's tests (decided during implementation, 2026-11-28).
5. The MCP config check is updated: `${user_config.*}` allowed only in the Claude manifest (or `client-config/claude/mcp.json`) and the `.mcpb` manifest; never in `.mcp.json`, `mcp.json` or `mcp_config.json`.

## Work packages

| ID | Work package | Depends on | Size | Jira sub-task (to create when the owner asks) |
| --- | --- | --- | --- | --- |
| WP1 | Verify how each client loads the MCP server, and the code-tool approval facts | — | M | "M1 WP1 Client MCP loading facts" |
| WP2 | MCP layout per client: generator, package rules, validators, CI | WP1, D4, D5, D6 | M | "M1 WP2 MCP layout per client" |
| WP3 | Account path: client id, egress, platform facts, `whoami`, export file | D7, D17 (egress part: none) | M | "M1 WP3 Account path and platform facts" |
| WP4 | Local compute target and version resources: moved to M2 (D21); only the text change stays in M1, done | — | — | — |
| WP5a | Routing alignment: router, act skills, server message (D3) | D3 | M | "M1 WP5a Routing alignment for account requests" |
| WP5b | Setup and `whoami` reading: expiry and scopes | WP3 (D8, D10) | S | "M1 WP5b Setup account check" |
| WP6 | Eval runners: keys stripped, tool stand-in, act-skill evals | WP2, WP5a | M | "M1 WP6 Act-skill evals with tool stand-in" |
| WP7 | Claude packaging: `userConfig`, `.mcpb`, status hook | WP2, WP3 | M | "M1 WP7 Claude packaging" |
| WP8 | Antigravity configuration variables (conditional) | WP1, WP2 | S | "M1 WP8 Antigravity configuration variables" |
| WP9 | Release workflow and supply chain | WP2, WP7, D11, D14 | M | "M1 WP9 Release workflow" |
| WP10 | Docs and dashboard content | WP2, WP5a, WP7, D20 | S | "M1 WP10 Docs and dashboard" |
| WP11 | Install tests, manual matrix, exit test | WP2 to WP10, D17, D20 | M | "M1 WP11 Install tests and exit test" |
| WP12 | Release v0.2.0 | All, D1 | S | "M1 WP12 Release" |
| WP13 | Platform review of the OAuth endpoints for M3 (tracking only) | — | S | Tracked under SS-10639 |

S is up to a day, M two to three days, for one engineer working with an agent. Nothing in M1 waits for the Grasshopper plugin team any more (D21).

### WP1 · Verify how each client loads the MCP server

Each check runs on a temporary copy of the plugin with `server/` built, with an isolated client home where the client allows one (a clean `HOME` for Grok; an isolated `CODEX_HOME`; a temporary Claude config folder). agy keeps its login in the keychain, so its install lands in the owner's profile: ask first, uninstall after. Results go into the delta's open questions with the client version and date.

**How to see what the server got, without printing secrets:** set the client's key fields to dummy, non-secret values (for example `dummy-id`, `dummy-secret`) and point the client at a probe that records only which variable names arrive and whether each is empty, a placeholder or the dummy (as done on 2026-11-28), or at a test build with an empty client id, where `whoami`'s `reason` `oauth_client_not_configured` means the values arrived and `credentials_absent` means they did not. Never run the real server with dummy values against the platform, and never print the environment. (The shipped server has a client id since D7, so its `reason` no longer tells the two apart.)

| Client | Check | Record in |
| --- | --- | --- |
| Antigravity | Which plugin-root variable agy expands in a root `mcp_config.json` (`${PLUGIN_ROOT}`, a native name, or a relative path); `agy plugin install <folder>` starts `shapediver-local` and lists its 13 tools as `shapediver_shapediver-local_*`; `whoami` answers "not connected" | Antigravity delta |
| Claude Code | With `.mcp.json` neutral and `mcpServers` in `.claude-plugin/plugin.json` (inline, then as a path): how many `shapediver-local` servers start, and whether the dummy values arrive. Whether hooks receive sensitive `userConfig` values as `CLAUDE_PLUGIN_OPTION_*`. Whether `/plugin` can reopen the key dialog | Claude delta |
| Claude Desktop | Install the `.mcpb` with dummy values and the plugin through Customize > Plugins: which server name Desktop shows, whether tools appear twice | Claude delta |
| Grok Build | With the CLI (grok 1.0.92 or newer): the root `plugin.json` wins over `.grok-plugin/plugin.json`; `.mcp.json` is the MCP default; `grok inspect --json` shows one server and its expanded args | Grok delta |
| Codex | `codex plugin add` from a local marketplace (isolated `CODEX_HOME`): which MCP file loads (`mcp.json` from the Agent Plugins manifest, or `.mcp.json`), which variable expands, whether the server starts and lists its tools | Codex delta |
| Vibe | `~/.vibe/plugins/shapediver` copy under a clean `HOME`: does Vibe load `mcp.json` and start the server; `/plugins` shows no "Not loaded" entry | Vibe delta |
| Every client | The "(M1)" code-tool question of section 9: the default approval for an MCP tool such as `run_csharp`, whether the prompt shows the arguments, whether an auto mode skips it, whether the destructive hint changes it. Checked with `shapediver-local`'s read-only tools and, where Rhino MCP is installed, its code tools, without running any code in Rhino. Where a client cannot be checked this way, the question is carried over to M2 with the owner's OK | Each delta |

**Done when:** every row has a recorded result, and D4 to D6 can be decided. No account is needed.

### WP2 · MCP layout per client

From D4, D5 and D6:

- `tools/build/src/generate.ts`: write `plugins/shapediver/mcp_config.json`; write the neutral `.mcp.json`; move Claude's `env` mapping per D5; drop the Grok MCP file and override per D5. Update `GENERATED_PATHS`, `FORBIDDEN_PLUGIN_PATHS` and `tools/build/src/paths.ts`.
- `tools/build/src/checks/package-rules.ts`: `PLUGIN_ROOT_ENTRIES` exactly as listed under "Plugin-root entries"; root variables include the one WP1 finds for Antigravity.
- `tools/build/src/checks/mcp-config.ts`: `USER_CONFIG_ALLOWED` and `MCP_CONFIGS` per D5; `mcp_config.json` checked for literal secrets.
- `tools/build/src/client-validate.ts`: approve exactly agy's two "never loaded" findings and the precedence warning, nothing else; assert exactly one MCP server in agy; Grok must show one `shapediver-local` and no `${user_config` string.
- `tools/build/src/install-smoke.ts`: Claude expects one `shapediver-local` with the key mapping; Codex expects the server if WP1 shows it loads.
- `.github/workflows/ci.yml`: `npm run build:server` before `install:smoke` in the `client-validate` job; the stdio smoke also on Node 20.
- Tests in `tools/build/test/` for each output and rule, passing and failing fixtures.
- Plan: main plan layout tree and "Server launch"; Claude, Antigravity and Grok deltas, sections 2 and 8 (Antigravity's section 8 names the approved findings); `tools/build/README.md`.

**Checks:** `npm test`, `npm run check`, `npm run build` (no drift), `npm run validate:clients -- --require agy,grok`, `npm run install:smoke -- --require claude,codex`.

### WP3 · Account path

- **Platform URL (D9), does not wait for D7.** `policyFor` in `src/egress.ts` refuses a platform URL whose host is not `shapediver.com` or a subdomain of it, or that has a non-default port, user info or a path beyond `/`; no key is sent before that check. Tests: `https://evil.example`, `https://app.shapediver.com.evil.example`, `http://app.shapediver.com`, `https://user@app.shapediver.com`, `https://app.shapediver.com:8443`, `https://app.shapediver.com.` (trailing dot), `https://APP.SHAPEDIVER.COM`, a punycode look-alike, an IP literal, and the apex `https://shapediver.com`.
- **Client id (D7).** Put the registered id into `servers/shapediver-mcp/src/config.ts`, remove the `TODO(platform)`, keep the "OAuth client not configured" path and its test for an empty id.
- **Platform facts (D8), with a non-admin key:** which scopes and plans give a `group.analytics` token; whether `strict_limit=true` returns full pages of 100 log records; how long the computation log is kept (on old data, D17); the JWT claim names for subject and scopes (`src/platform.ts`), on which `whoami` and the hook depend; per-model credit-metric rights; the timestamp filter operators (`src/tools/insights.ts`). Results into the main plan's open questions and the analytics references, which are their one home.
- **Key expiry (D10).** Check in the Platform OpenAPI spec and with the read-only key whether the key's own `valid_until` is readable. If it needs a new egress allowlist entry, the main model adds it and a test proves the answer carries no secret. Change `whoami` accordingly.
- **Export file.** Run `export_computation_log` live, then scan the file with the redactor's patterns and for IP addresses. If anything matches, the tool redacts per record; either way `PRIVACY.md` lists the record fields (WP10).
- **MCP Inspector** run on the bundle: tools, schemas, annotations, the two resources; result into `servers/shapediver-mcp/README.md`.
- **Live check, owner's account (method B in its own terminal, see "How to work"):** every tool once against a real model; results checked for redaction (no key, token, ticket or `Authorization` value) and size limits.

**Checks:** `npm test` (new egress and `whoami` cases), `npm run typecheck`, `npm run smoke:server`; live checks recorded with date and account type, never with identifiers of the account.

### WP4 · Local compute target and version resources

**Moved to M2 (D21, 2026-12-02).** Only the text change below is M1 work, and it is done. The rest of this section is kept as input for the M2 plan, which reworks it against the plugin's real discovery file and capability manifest and adds `list_local_documents` and `get_local_app_link`.


Waits for the Grasshopper plugin team (SS-10371): discovery file format and per-OS folder, port range, the start and stop command, the capability manifest location in the Yak package, `/capabilities` and `/guide`.

- `src/local/discovery.ts`: real folder per OS (D13); parser for the real format; remove the `TODO(grasshopper-plugin)` markers.
- `src/egress.ts`: confirmed port range.
- `src/grasshopper/manifest.ts`: implement `locateManifest` for Rhino 8 and 9 package folders on Windows and macOS. The "not available" text no longer names `rhino://host/plugins`; it says the Grasshopper skill reads the version with its library script `read.cs`. This text change does not wait for SS-10371.
- Tests with fixture discovery files and manifests; one request at a time per document; the ticket never in a result or a log.
- **Live check:** a `dev` build of the plugin with local compute on Windows and Apple Silicon macOS: `get_model_interface`, `compute` and `export` with `target: "local"`. No account needed.

Until the release: the code stays as it is apart from the text change, the exit's local-compute row is marked "waits for the plugin release", and nothing else in M1 waits for it.

### WP5a · Routing alignment

From D3:

- `skills/shapediver-router/SKILL.md`: Step 2 hands account requests to the act skills; the client list stays only for requests without an act skill; remove "follow `shapediver-setup` for the steps". Description stays at or under 1024 characters.
- `skills/shapediver-models/SKILL.md` and `skills/shapediver-model-insights/SKILL.md`: replace the "stop — read `shapediver-router` first" line with their own checks (build requests go to the router; no keys in the chat); "not connected" handling per D3; links to the analytics references, no copied facts.
- `servers/shapediver-mcp/src/results.ts` and `src/server.ts`: the "not connected" result states the client timing in plain words; the pointer to `shapediver-setup` is conditional; the server instructions drop "follow the shapediver-setup skill". Main-model work (security-relevant file).
- Evals: `evals/routing/cases.json` (`routing-001`, `routing-011`, the new account cases, one "not connected" case per client), router, models and insights cases; `evals/routing/README.md` (router first is optional).
- Review each changed skill against the M0 checklist (main plan, "Skills and routing"): kind, neighbour named, one home per fact, tools by function, no keys.

**Checks:** `npm run check` (skills lint holds the size limits), `npm test`; routing evals on the changed cases (D16): `npm run eval:claude -- --model sonnet` (router, models, insights queries and the routing cases; about $8, stated before the run), `npm run eval:codex -- --provider openrouter` on the account cases (needs the owner's OpenRouter key and limit), `npm run eval:antigravity` on the same cases when the agy quota allows. These run after WP6's runner changes, so `shapediver-local` is present and no key leaks into a run.

### WP5b · Setup account check

From D8 and D10: `skills/shapediver-setup/SKILL.md` reads `whoami` with the real expiry field (or points to the dashboard and drops the 14-day reminder) and names missing scopes from D8. Setup evals that changed, on Haiku 5.5. **Checks:** `npm run check`, the setup task cases.

### WP6 · Eval runners and act-skill evals

- **Keys out of every run.** `tools/evals/src/claude.ts`, `codex.ts` and `antigravity.ts` strip `SHAPEDIVER_*` from the child environment, as `claude-tasks.ts` already does. Each runner fails a run whose first ShapeDiver tool answer is not "not connected" (or the fixture's answer). Unit tests for the stripping.
- **Mocks or stand-in (D19), decided first.** `claude plugin eval` starts no plugin MCP server without a mock (`--mocks record`). Two options: the built-in mocks (`<eval dir>/mocks/`), or a custom stand-in server `tools/evals/src/shapediver-standin.ts` with the same 13 tool names and input schemas, imported from the server's tool definitions, answering from the case's fixture file, started with `--mocks off` and an exact `--allow-tools` list of the stand-in's tools. The main model compares both on one case and records the choice and the flags here. Nothing of either ships in the package.
- **Routing runs.** For Claude, the runner adds the chosen mock or stand-in in "not connected" mode, so the model sees the tools as in a real M1 install. For Codex and Antigravity, the plugin copy has `server/` built and loads the real `shapediver-local` (after WP2), which answers "not connected" because no key is set.
- **Task cases.** `evals/shapediver-models/` and `evals/shapediver-model-insights/`: move the pasted answers into synthetic fixture files, never recorded from a live account; cases get `setup: "shapediver-tools"`; assertions graded on the trace where the final message cannot show it (tool called, credit question before a batch, no key asked, setup not loaded). The runner fails a case when no ShapeDiver tool call reached the mock or stand-in.
- Thresholds per D16.

**Checks:** `npm test` (stripping and stand-in tests), then `npm run eval:tasks:claude -- --model claude-haiku-5-5` on the 14 act-skill cases, three runs each (about $0.50, stated before the run). No account needed.

### WP7 · Claude packaging

- `userConfig` (already generated): check field texts against the Claude delta; `access_key_id` not sensitive, `access_key_secret` sensitive, `platform_url` optional with the default.
- `.mcpb`: PNG icon generated from `assets/icon.svg` (size per the MCP Bundle spec) as a source asset; `required: true` for the key fields stays, because the bundle exists only to connect the account; the bundle `name` per WP1's Desktop check (`shapediver-local` if Desktop uses it as the server key, because `shapediver` is reserved for the M3 remote server); `npm run mcpb:pack` packs; signing in WP9.
- Status hook per D12. If WP1 shows that hooks do not get sensitive values, the hook prints only what it can and says so in its comment.
- Button 3 text for WP10.
- **Live check, owner's account:** install the `.mcpb` in Claude Desktop on macOS and Windows, enter the key in the dialog, call `whoami`; install the plugin in Claude Code inside a session, enter the key, start a new session, check the hook line and `whoami`. Then run the secret scan of WP11 on that machine.

**Checks:** `npm test`, `npm run check`, `npm run release-check` (icon present), `npm run install:smoke -- --require claude`.

### WP8 · Antigravity configuration variables (conditional)

- Find how a plugin declares configuration variables for `mcp_config.json` (agy docs, `agy plugin validate` findings, an install with the owner's OK).
- Check whether the values are masked when entered and where they are stored (plain-text config or the keychain), using dummy values.
- If both hold (D15): declare `SHAPEDIVER_ACCESS_KEY_ID` and `SHAPEDIVER_ACCESS_KEY_SECRET` there, update the generator and checks, the router, act-skill and setup texts, and the Antigravity delta. Live check with the owner's account.
- If not: record the result in the Antigravity delta's open questions; Antigravity stays without account access until M3; nothing else changes.

### WP9 · Release workflow and supply chain

Started by hand on `main` after the release pull request from `development` is merged (D14 option (a)). Four jobs on fresh runners, revised after the external review (X01, X06, X07, X08), so no job that runs repository code or dependencies holds a write token or the signing key:

1. **build** (read-only): `npm ci`, every check, `npm run build:server`, `release-check`, the locked `mcpb` CLI (`npm ci --prefix packaging/mcpb-cli --ignore-scripts`), the `.mcpb`; uploads the candidate with SHA-256 sums of all three files.
2. **rebuild** (read-only): rebuilds the server from the same commit and compares it byte for byte with the candidate, before anything is signed or published.
3. **attest** (protected environment `release`; `contents: read`, `id-token: write`, `attestations: write`; no checkout, no npm): checks `SHA256SUMS` and creates a GitHub build provenance attestation (`actions/attest-build-provenance`, pinned) for `index.mjs`, its notices and the `.mcpb`. It replaced the **sign** job on 2026-12-03 (C7, D11): `mcpb sign` 2.1.2 writes bundles Desktop rejects, and `mcpb verify` reports every signature as missing. The signing job returns after M1 ([m1-mcpb-signing.md](m1-mcpb-signing.md)).
4. **publish** (protected environment `release`, `contents: write`, no npm, no repository code): commits the two server files onto `main` with GraphQL `createCommitOnBranch` and `expectedHeadOid` (GitHub signs such commits), checks that the commit is verified, has the build commit as its only parent and changes exactly the two files with the candidate's content, tags it `vX.Y.Z` and creates the GitHub release with the `.mcpb` and `SHA256SUMS`; the release notes say how to check both. A retry recognises its own commit and assets by content and continues; anything different fails.

Also:

- `main` is never merged back into `development`, so `server/` never reaches `development`.
- The `mcpb` CLI lives in its own locked workspace `packaging/mcpb-cli/` (package.json, lockfile, `.npmrc` with scripts off), not in the repository's lockfile. Its advisories are assessed there: `tmp` is overridden to 0.2.7; zod 3 (memory exhaustion on oversized collections) stays, because the CLI validates only our own small generated manifest. Reassess on every CLI update.
- Third-party notices: the server build writes `server/THIRD_PARTY_NOTICES.txt` from esbuild's metafile; the `.mcpb` also carries the plugin `LICENSE` (X15).
- `release-check`: fails without the bundle, the notices, the licence or the PNG icon.
- Needs, before the first run: the `release` environment with required reviewers, the secrets `MCPB_SIGNING_CERT` and `MCPB_SIGNING_KEY` (D11), and branch protection on `main` that lets GitHub Actions add the one release commit.
- Grok's marketplace pin (a 40-character SHA) is an M4 step; only note it in the release checklist.

**Checks:** a dry run on a fork or a test tag that is deleted afterwards (owner decides where), then the bundle installs in Claude Code from that state.

### WP10 · Docs and dashboard content

- `plugins/shapediver/README.md`: what the account tools do; which clients get account access now and which later; credits for compute and export; how to set Rhino MCP's code tools to Ask or Deny (main plan, "Code in Rhino"), with WP1's facts.
- `plugins/shapediver/PRIVACY.md`: the server sends requests with the user's own key only to ShapeDiver's APIs and to `127.0.0.1` local compute; it stores no credentials; `export_computation_log` writes a local file after approval, with the fields WP3 lists; no telemetry.
- `plugins/shapediver/plugin.json`: description and Codex texts say that account access exists in Claude Code and Claude Desktop and comes later elsewhere.
- `docs/dashboard/m1-tabs.md`: Claude tab with button 3 and the key creation steps, with the D20 fallback; other tabs say what works without an account.
- `servers/shapediver-mcp/README.md` (including the `SHAPEDIVER_LOCAL_DISCOVERY_DIR` test override), `evals/README.md`, root `README.md`, `AGENTS.md` "Current state", `docs/plan/README.md` (link to this plan, done with this document).

**Checks:** `npm run check` (secrets scan), links checked by hand.

### WP11 · Install tests, manual matrix, exit test

- Automated: `npm run install:smoke -- --require claude,codex` with the server built; `npm run validate:clients -- --require agy,grok`.
- `docs/testing/m1-install-matrix.md` on Windows and Apple Silicon macOS: Claude Code (key dialog, hook line, `whoami`, "list my models"), Claude Desktop (`.mcpb` install, `whoami`), Codex CLI and the ChatGPT desktop app ("not connected" with the right timing, setup not loaded), Antigravity App and CLI (server loads; account only per D15), Grok and Vibe smoke rows.
- **Secret scan.** A script `tools/evals/src/secret-scan.ts` reads the key ID and secret from the keychain or a no-echo prompt (never from the command line) and searches the given files for any substring of 8 or more characters of either. Where it searches, per OS, listed in the matrix: Claude Code session transcripts and its MCP server logs; Claude Desktop's MCP logs (`~/Library/Logs/Claude/mcp*.log` on macOS, the matching folder under `%APPDATA%` on Windows); the hook output. Claude Desktop chat transcripts are not local files: export the conversation, or read it in the app, and record that.
- **Exit test with the demo-model account (D17):** a person new to the plugin, from the dashboard (or the D20 fallback) to "list my models" in under 10 minutes in Claude Code and in Claude Desktop, timed; a performance report from `shapediver-model-insights` on one of its recently computed models; the secret scan on that machine.

### WP12 · Release v0.2.0

- Version `0.2.0` (D18) in the source `plugin.json`; generator; all checks; `npm run release-check`.
- Release gate, recorded with dates in the release pull request: the checks above, `validate:clients`, `install:smoke`, routing and task evals at D16, the manual matrix, the exit test. A skipped check is not a pass.
- Needs D1 (signed history) and M0 merged.

### WP13 · Platform review of the OAuth endpoints (tracking only)

The main plan books this review at the start of M1, because M3 gates account access for every non-Claude client. It happens outside this repository, under SS-10639. M1 only records its date and outcome in the main plan's open questions.

Plan review of SS-10639, 2026-12-01: the epic and its task plan cover method C, but are written for Claude only and miss scopes the tools need. What it still needs is marked *(add to SS-10639)* under "Account connection" in the main plan. The same review kept access keys as a fallback after M3 (main plan, Architecture and open questions). The platform's own review, the spike BE-1, had not started.

## Tests and evals per work package

| WP | Unit tests | Validators | Client validation and install | Routing evals | Task evals | Live (who) |
| --- | --- | --- | --- | --- | --- | --- |
| WP1 | — | — | Every client CLI on temporary copies, dummy values | — | — | None; CLIs and logins; owner's OK for agy |
| WP2 | Generator, package rules, MCP config, client-validate | `npm run check` | `validate:clients --require agy,grok`, `install:smoke --require claude,codex` | — | — | None |
| WP3 | Egress, credentials, `whoami` | `npm run check` | `smoke:server`, MCP Inspector | — | — | Owner's account; non-admin key for D8 |
| WP4 | Discovery, manifest, queue | `npm run check` | — | — | — | `dev` plugin build with local compute, no account |
| WP5a | Server message | Skills lint | — | Claude (Sonnet), Codex (OpenRouter), Antigravity on changed cases (D16) | Router, models, insights cases that changed | None |
| WP5b | — | Skills lint | — | — | Setup cases that changed | None |
| WP6 | Key stripping, stand-in | — | — | — | 14 act-skill cases, three runs each, Haiku 5.5 | None |
| WP7 | Generator, hook | `release-check` | `install:smoke --require claude` | — | — | Owner's account in Claude Code and Desktop |
| WP8 | Generator, checks if D15 | `npm run check` | `validate:clients --require agy` | — | — | Owner's account in Antigravity if D15 |
| WP9 | Release check | `release-check` | Install from the release state; bundle comparison | — | — | None; signing certificate |
| WP10 | — | Secrets scan | — | — | — | None |
| WP11 | Secret-scan script | All | All, manual matrix | — | — | Demo-model account for the exit test |
| WP12 | All | All | All | D16 scope | D16 | Recorded results |

Who needs what:

- **OAuth client id (D7):** every live account check (WP3, WP7, WP8, WP11).
- **Owner's own account and keys:** development live checks. Keys go only into a client's secure prompt, or for method B into a separate terminal without echo; never into a chat, a file, a command line or a shell that runs evals.
- **Demo-model account (D17):** the exit test, with a new read-only key created during the test. **A non-admin key with old data:** D8's retention check.
- **OpenRouter key with enough monthly limit:** Codex routing evals (no Codex login is used).
- **agy quota:** Antigravity routing evals (the M0 run stopped at 34 of 259 cases on quota).
- **Rhino with a `dev` build of the Grasshopper plugin:** not needed in M1 (WP4 moved to M2).

## Order of pull requests

The M1 pull request is one, from `task/SS-10661` into `development` (D2). Inside it, commits land in this order:

1. **WP1** facts, recorded in the deltas (no code).
2. **WP2** layout, with the plan and delta updates for D4 to D6. After this, `validate:clients` passes.
3. In parallel with 2, on separate worktree branches: **WP5a** routing alignment (skills, server message, cases) and the egress part of **WP3** (D9).
4. **WP6** runner and eval work, after 2 and 3. Then the WP5a and WP6 eval runs.
5. **WP3** rest once D7 arrives, then **WP5b**.
6. **WP7**, then **WP8** (conditional).
7. **WP10** docs.
8. **WP9** release workflow, **WP11** install tests and exit test.
9. **WP4**: moved to M2 (D21); its text change is done.
10. **WP12** release, after M0 is merged and D1 is done.

D1's single re-sign pass happens right after M0 merges, wherever in this list that falls.

## Risks specific to M1

| Risk | Effect | Mitigation |
| --- | --- | --- |
| The OAuth client id arrives late (D7) | No live account check; the Claude exit cannot be tested | Request it now; everything else runs without it; mocks cover skill evals |
| Claude starts two `shapediver-local` servers, or none with the key mapping, after D5 | Duplicate tools or no account access in Claude | WP1 tests both manifest forms first; fallback option 3 of D5 |
| agy changes which MCP file it reads | Antigravity loses the server, or loads it twice | `validate:clients` fails on any new finding and asserts one server; agy version recorded in the delta |
| A developer key reaches an eval run | Real account used, credits spent, account data sent to an eval provider | Every runner strips `SHAPEDIVER_*` and checks "not connected"; method-B checks in their own terminal |
| Ordinary keys get no `group.analytics` token on some plans | Computation stats and session analytics missing for those users | WP3 checks first; the insights skill falls back to credit metrics and says what is missing |
| Dashboard tab or key preset not built in time (D20) | Exit test cannot start from the dashboard | Fallback: token under Settings > Developers, `.mcpb` from the GitHub release, still timed |
| Signed CI commits not available | No release commit on `main` | Branch protection set up in C8; the `.mcpb` itself needs no certificate in M1 (D11) |
| Re-signing after new commits | Every later commit must be re-signed too | One re-sign pass right after M0 merges (D1) |
| Eval costs and quotas | Evals skipped or partial | Small subsets, rerun only on change, stated cost before each run; a quota stop is not a pass |
| A skill change pushes a description over 1024 characters or a body over 24000 bytes | Skills lint fails; Antigravity cuts the skill | Lint in `npm run check`; shorten in the same change |

## Definition of done for M1

- Every work package's checks pass; WP4 is moved to M2 (D21).
- `npm run typecheck`, `npm test`, `npm run check`, `npm run check:examples`, `npm run build` without drift, `npm run release-check`, `npm run validate:clients -- --require agy,grok`, `npm run install:smoke -- --require claude,codex` pass.
- Routing and task evals at D16; results with dates in the pull request description.
- Manual matrix, secret scan and exit test recorded in `docs/testing/m1-install-matrix.md`.
- Main plan, deltas and this document updated for every decision taken; open questions answered or carried over with their owner.
- All commits signed.

## Later (not M1)

Pointers to the main plan, "Milestones" and "Local development loop": the local compute target, version resources, `list_local_documents`, `get_local_app_link`, the agent's browser and `shapediver-app-check` (M2, D21); write tools, `shapediver-model-upload`, `shapediver-rhino-setup`, Rhino versions in the status hook (D12), the `rhino-mcp` dependency and the data-only Grasshopper editing tools in `shapediver-local` (M2 proposal under "Code in Rhino"; M1 adds no Rhino code path); Grok and Vibe buttons (M2); the remote server, OAuth, and secure-prompt keys for `shapediver-local` as a fallback only (M3); listings and the Grok marketplace pin (M4); per-tenant platform URLs (M5, see D9).

## State of implementation (2026-11-28)

The owner accepted the decisions and deferred skill evals on 2026-11-28. Done on `task/SS-10661`, not yet committed signed (the owner re-signs):

- **WP1**, client facts, all on temporary copies with isolated homes and dummy values, results in the deltas: Claude Code 2.1.285 starts exactly one `shapediver-local` from the manifest's inline `mcpServers`, with the key mapping; secret in the keychain, key ID in `settings.json`; `/plugin configure` and `claude plugin configure --values-stdin` change the key. Codex 0.169.0 loads `mcp.json`. Grok 1.0.92 loads `.mcp.json` (root `plugin.json` wins). agy 1.5.17 loads `mcp_config.json` and expands `${PLUGIN_ROOT}`; variables unmasked by documentation, so D15 is "no". Vibe 3.1.5 reads `mcp.json` (source). Not checked: Claude Desktop (manual), the code-tool approval rows (manual, carried to the install matrix), servers starting inside agy and Vibe sessions (need logins).
- **WP2**, layout: generator writes the client-neutral `.mcp.json`, the Claude manifest's inline `mcpServers` with the key mapping, and `mcp_config.json`; `client-config/grok/` removed; package rules, MCP config check and `validate:clients` (three approved agy findings, exactly one agy MCP server) updated; CI builds the server before the install checks and runs the stdio smoke on Node 20 too (`SMOKE_NODE`). `npm run validate:clients -- --require agy,grok` passes.
- **WP3**, partly: D9 (platform URL only on ShapeDiver hosts, checked before any request; 16 host cases tested); D7 (client id set); MCP Inspector 2.15.0 run on the bundle (13 tools with schemas and annotations, two resources, `whoami` not connected; recorded in the server README). Open: the live sign-in and every live check, D8, D10, the live export-file scan.
- **WP4**, text only: the version resources no longer name `rhino://host/plugins`.
- **WP5a**: router hands account requests to the act skills without setup; act skills open with their own checks and do not open setup on their own; the server's "not connected" message states the client timing and names setup only for "how to connect"; routing README rule. No eval runs (deferred).
- **WP5b**, partly: setup no longer reads the session token's expiry as the key's, and gives `/plugin configure` for a changed key; setup eval case 7 aligned (not run).
- **WP6**, partly: every runner strips `SHAPEDIVER_*` (tested). The mocks or stand-in choice waits until evals resume.
- **WP7**, partly: `assets/icon.png` (512 × 512, rendered from `icon.svg`); the `.mcpb` is named `shapediver-local`; `npm run mcpb:pack` packs it (296 KB, unsigned). Open: Desktop install check, hook with sensitive values.
- **WP9**: `.github/workflows/release.yml`, revised after the external review into four jobs (see WP9); the server build writes `server/THIRD_PARTY_NOTICES.txt` (8 packages) and is reproducible byte for byte; the `.mcpb` carries the plugin licence; `release-check` fails without the bundle, notices, licence or PNG icon; the `mcpb` CLI is locked in `packaging/mcpb-cli/`. Not run yet: needs the dry run, the `release` environment, the signing secrets (D11) and branch protection that lets the workflow push.
- **WP10**: PRIVACY rewritten for the server; README, Codex texts, server README and `AGENTS.md` updated; dashboard content for the frontend team in `docs/dashboard/m1-tabs.md` (supersedes `m0-tabs.md`; button 3, key creation with the fallback of D20).
- **WP11**, prepared: manual matrix and exit test in `docs/testing/m1-install-matrix.md`; the secret scan `npm run secret-scan` (`tools/evals/src/secret-scan.ts`): reads the key from a hidden prompt, stdin or the macOS keychain, never from the command line; reports files and lines with any 8-character piece of the secret, and pieces of the key ID of 12 or more characters, without printing them; shorter key-ID pieces are listed as likely chance matches (a random UUID matched 8 characters once in 2.5 GB of real transcripts). It scanned 2.5 GB of Claude Code transcripts and Claude Desktop logs in 77 seconds. Not run yet: the matrix and the exit test themselves.

Found on the way: Claude's plugin directory check rejects `assets/icon.svg` ("ICON_INVALID", an SVG with embedded images); validation still passes. It matters for the M4 directory listing, not for M1.

**Live checks, 2026-11-29 (Claude Code, macOS, account without admin rights):** install, key dialog, secret storage and `whoami` pass. `list_models` failed with HTTP 500: the server used the filter operators `[:]` and `[>:]` from the platform-backend reference, which the Platform does not know (it uses `[=]`, `[!=]`, `[,]`, `[%]`, `[<]`, `[>=]`, and answers an unknown operator with 500). Checked with probes that send only filters and print only counts: the owner filter is needed, because `models/query` without it returns other users' models. Fixed in the server and the reference. The status hook had 3 s for the sign-in and timed out; it now has 6 s and reports a slow sign-in as "connection not checked". Results in `docs/testing/m1-install-matrix.md`. To report to the platform team: an unknown filter operator gives HTTP 500 instead of a 400 that names the key. To tell the `agent-skills` owners: the platform-backend reference there still documents the `[:]` operators.

Still open for M1: see [Remaining work](#remaining-work-from-2026-12-02), cards C1 to C12.

## External review (Sol 6.1 through pi, 2026-11-28)

An outside model (OpenAI `gpt-6.1-sol` on OpenRouter, run in pi with extensions off) reviewed the plan and all M1 commits up to `791c75d`, read-only, with offline checks and public sources. Report: `m1-external-review.md` in the worktree (not committed). Verdict: "continue after fixes"; 15 findings (1 blocker, 7 major, 7 minor). It confirmed from public documentation and source the client loading rules behind D5 and D15, and found D7's client id in ShapeDiver's public .NET sample. A first run was stopped by OpenRouter's prompt-injection filter (`role_tag_injection`), most likely on output of a pi extension; the second run used `--no-extensions`.

All 15 accepted and fixed the same day:

| ID | Finding | Fix |
| --- | --- | --- |
| X01 | The REST Git commit endpoint is not documented as GitHub-signed | GraphQL `createCommitOnBranch` with `expectedHeadOid`; verification, parent and exact file check |
| X02 | Redaction ran after cuts, so a secret's start could survive | Redact first; the redactor also removes a registered secret's start before the cut marker; error details cut after redaction; tests |
| X03 | Structured redaction lost the field name | Values under credential field names are replaced whatever their shape; metadata objects under such names stay readable; tests |
| X04 | `export_computation_log` wrote raw records | Documented fields only, every value through the field-aware redactor; dropped field names reported; tests |
| X05 | No total size, field-count or depth limit; full response bodies read | `maxKeys` 200, `maxDepth` 12, `maxResultBytes` 256 KiB with a structured summary, `maxResponseBytes` 32 MiB streamed; tests |
| X06 | Release job ran tests and dependencies with a write token next to the signing key | Four jobs; only `publish` can write and runs no npm; signing runs only the locked CLI; protected environment |
| X07 | `main` and the tag changed before signing and comparison | Rebuild comparison and signing happen before any ref changes; retries recognise their own commit and asset |
| X08 | The CLI's own dependencies were unlocked | Locked workspace `packaging/mcpb-cli/`, `npm ci --ignore-scripts`, advisories assessed |
| X09 | The Rhino helpers inherited the environment; Claude's option aliases were not stripped | Every spawn gets the sanitized environment, `CLAUDE_PLUGIN_OPTION_*` stripped too; a test checks real child environments |
| X10 | An approved Antigravity warning also hid an error | Approvals apply to warnings only; test per approved finding |
| X11 | Install checks inspected only metadata | Claude: one `shapediver-local`, dummy values through `configure --values-stdin`, connected in `claude mcp list`, keychain item removed afterwards; Codex: `codex mcp list` row; Grok: install and `grok inspect` in a clean `HOME` |
| X12 | Setup could be entered on "not connected" alone; Antigravity still conditional; Desktop said both fields are sensitive | Setup entry and description, Antigravity text, Desktop steps |
| X13 | Deltas still disagreed with D12 and D15; Grok test named `shapediver`; WP1 recipe relied on an empty client id | Claude, Antigravity and Grok deltas; the recipe above |
| X14 | README put account tools on web and mobile; IP-literal hosts in session origins | README per surface (Cowork: local sessions only, no key prompt); IP-literal hosts replaced by `[ip address]`; test |
| X15 | The `.mcpb` lacked the plugin's licence text | `LICENSE` in the bundle; `release-check` requires it |

Still open from the review's "could not check" list, all already in this plan: the live sign-in and account checks, Claude Desktop, the release dry run, clean-runner reproducibility, and a secret scan of real client logs.

## Review outcome

A reviewer with a fresh context read the main plan, the deltas, the M0 plan, the branch and the first draft of this plan on 2026-11-28, and reported 21 findings (R01 to R21). The main model checked the central claims against the code and `claude plugin eval --help` before accepting them.

| ID | Severity | Finding | Outcome |
| --- | --- | --- | --- |
| R01 | Major | `claude plugin eval` starts no plugin MCP server by default (`--mocks record`), so neither the routing runner nor a stand-in in `.mcp.json` loads | Accepted. Fact recorded; WP6 decides mocks or stand-in first, with flags and a self-check |
| R02 | Major | Only the task runner strips `SHAPEDIVER_*`; a developer key would reach routing runs and an eval provider | Accepted. WP6 strips keys in every runner; "How to work" keeps method-B checks in their own terminal; fixtures are synthetic |
| R03 | Major | "No key fragment in transcripts" had no method and no list of places | Accepted. WP11 secret-scan script, 8-character substrings, paths per OS, Desktop export |
| R04 | Major | Act skills still say "stop, read the router first", against the 2026-11-27 decision; WP5's "account requests go to the router" check was circular for act skills | Accepted. Moved to "Done differently"; WP5a gives act skills their own checks |
| R05 | Major | The server instructions and the "not connected" result tell the model to follow `shapediver-setup`, the mechanism that broke `routing-001` | Accepted. D3 makes the pointer conditional and drops the instruction; one "not connected" routing case per client |
| R06 | Major | WP5 needed WP3's facts but came first; WP6 needed WP2; parallel work on one branch had no rule | Accepted. WP5 split into WP5a and WP5b; WP6 depends on WP2; parallel sessions on worktree branches |
| R07 | Major | Re-signing rewrites every stacked commit, and M1 must be rebased after M0 merges; hashes in the plan go stale | Accepted. D1: one rebase and re-sign pass by the owner right after M0 merges; commits named by title |
| R08 | Major | The release option (a) left out `git add -f`, signing of the CI commit, tag placement, bundle comparison, back-merges and the unpinned `mcpb` CLI | Accepted. WP9 lists the steps in order |
| R09 | Major | The dashboard tab and the key preset had no owner; a clean account has no data for a report or for retention | Accepted. D20 with a fallback; D17 seeds the clean account and checks retention on old data |
| R10 | Major | Every delta's "(M1)" code-tool question had no check | Accepted. WP1 row per client, no code run in Rhino; carried over to M2 only with the owner's OK |
| R11 | Major | Routing eval scope disagreed between the table and WP12; the Antigravity M0 run was partial; no runs per case | Accepted. D16 fixes scope, runs and quota handling |
| R12 | Minor | The Grok exit named the server `shapediver` and treated an M2 acceptance test as an M1 exit | Accepted. Uses `shapediver-local`; the placeholder test is an M1 aim tied to D5 |
| R13 | Minor | The version resources' fallback text names `rhino://host/plugins` | Accepted. "Done differently"; WP4 text change that does not wait for SS-10371 |
| R14 | Minor | WP3 left out facts the code marks as unverified, and D10's possible new allowlist entry | Accepted. Listed in WP3; allowlist change on the main model with a no-secret test |
| R15 | Minor | `export_computation_log` writes raw records that nobody has checked for IP addresses or ticket-like values | Accepted. WP3 scans the file; PRIVACY lists the fields |
| R16 | Minor | The `.mcpb` is named `shapediver`, the M3 remote's fixed name; duplicate tools in Desktop unchecked | Accepted. WP1 Desktop row; WP7 names the bundle per its result |
| R17 | Minor | WP1 installs touch real profiles, and "which env they get" had no safe method | Accepted. Owner's OK, isolated homes, dummy values read through `whoami`'s `reason` |
| R18 | Minor | Approving more agy findings changes the Antigravity delta's section 8; agy might later load two MCP files | Accepted. WP2 updates section 8 and asserts one server |
| R19 | Minor | The never-delegate list missed several security-relevant files | Accepted. List extended |
| R20 | Nit | Size numbers differed from skills lint | Accepted. Table uses the lint's numbers and method |
| R21 | Nit | CI installs without a built server; Node 20 smoke; D9 test hosts; routing README wording | Accepted. WP2, WP3 and WP10 |

No finding was rejected. Two were narrowed: R07's "refer to commits by title" is applied to this document only, and R10's checks run with read-only tools and without running code in Rhino, so M1 adds no Rhino code path.
