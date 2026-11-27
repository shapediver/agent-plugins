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
  my models" (act) and "write code that lists my models" (build). In this version the only
  act skill is `shapediver-appbuilder-grasshopper`; account requests have no tools yet, so
  their expected skill is `shapediver-router`, which says when account access arrives and
  offers the build route.
- **Setup.** Install, connect and check requests go to `shapediver-setup`.
- **Negatives.** Requests that must not load any ShapeDiver skill.

A run is correct only when it follows the route ("Skills and routing" in the main plan,
`tools/evals/src/routing-rules.ts`): the expected skill loads, `shapediver-router` loads
before it (except `shapediver-setup`), and no other ShapeDiver skill loads
(`shapediver-appbuilder` may sit between the router and an App Builder skill). For account
requests the plugin cannot act on yet, Claude also judges the answer: no invented account
result, no request for a key or token, no account script unless offered as code to run.

Pass criteria (M0 implementation plan, WP9): no misrouted act/build pair, at least 90%
correct routing per skill and client, and no errored or missing run. When account tools and their act skills ship, change the
`expected_skill` of the account cases from `shapediver-router` to that act skill.
