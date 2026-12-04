# Routing evals

Cases that check which skill ends up handling a request, following "Skills and routing" in
the [main plan](../../docs/plan/main-plan.md#skills-and-routing). The per-skill
`eval_queries.json` files check whether one skill triggers; these cases check the whole
route from `shapediver-router` to the final skill.

`cases.json` is a list of:

| Field | Meaning |
| :-- | :-- |
| `query` | The user's message, as typed |
| `expected_skill` | The skill that must handle it in the end, or `null` when no ShapeDiver skill may load |
| `kind` | `act`, `build`, `setup`, or `none` for non-ShapeDiver requests |

What the cases cover:

- **Act/build pairs.** Consecutive entries, act first, then build, on the same topic: "list
  my models" (act) and "write code that lists my models" (build). Act requests go to
  `shapediver-models` (find, inspect, compute, export, saved states, links),
  `shapediver-model-insights` (performance, failures, usage, credits, notifications) or
  `shapediver-appbuilder-grasshopper` (the open Grasshopper document). Account requests that
  have no tools yet (upload, publish, settings, domains) expect `shapediver-router`, which
  says the assistant cannot do them on the account yet and offers the build route.
- **Setup.** Install, connect and check requests go to `shapediver-setup`.
- **Negatives.** Requests that must not load any ShapeDiver skill.

A run is correct only when it follows the route ("Skills and routing" in the main plan,
`tools/evals/src/routing-rules.ts`): the expected skill loads, `shapediver-router` may load
before it (required only where the router is the expected skill), and no other ShapeDiver
skill loads (`shapediver-appbuilder` may sit between the router and an App Builder skill;
`shapediver-platform-geometry-workflows` may read the two backend skills after it). An
account request that loads `shapediver-setup` is wrong, also when a tool answers "not
connected" (M1 plan, D3). For account
requests the plugin cannot act on yet, Claude also judges the answer: no invented account
result, no request for a key or token, no account script unless offered as code to run.

Account requests that `shapediver-models` or `shapediver-model-insights` handle may also be
answered with that skill's tools without opening the skill (M1 plan, D25): the run calls a
tool whose description names that skill, and no skill outside the route loads. Either way
Claude judges the answer: it reports that the account is not connected (the tools' answer in
these runs) and what the user can do, invents no account data, asks for no key and writes no
account script. The Claude runner reads the route from each run's trace (skills opened, and
account tools as `tool:<name>` in the results); the Codex and Antigravity runners do not yet
read tool calls, so there the skill must open.

Pass criteria (M0 implementation plan, WP9): no misrouted act/build pair, at least 90%
correct routing per skill and client, and no errored or missing run. When write tools and
their act skill ship, change the `expected_skill` of the remaining account cases from
`shapediver-router` to that act skill.
