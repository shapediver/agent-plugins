# AGENTS.md

> This guide came from `shapediver/agent-skills`. In this repository the main plan
> (`docs/plan/main-plan.md`) and `AGENTS.md` take precedence where they differ.

Guidance for AI agents working in this repository.

This repository contains ShapeDiver-focused Agent Skills. Most work here is not
"write a new skill from scratch", but "make a targeted change without breaking
the routing model, downstream handoffs, eval coverage, or public docs".

## Purpose

The repo currently provides 10 public skills:

- `shapediver-router`: entry for account requests and unclear ones
- `shapediver-viewer`: custom Viewer V3 frontend work
- `shapediver-appbuilder`: App Builder router
- `shapediver-appbuilder-iframe`: iframe embedding
- `shapediver-appbuilder-theme`: App Builder theming / branding
- `shapediver-appbuilder-fork`: App Builder React fork workflow
- `shapediver-appbuilder-grasshopper`: authoring an App Builder app in Grasshopper through Rhino MCP
- `shapediver-platform-backend`: Platform Backend specialist
- `shapediver-geometry-backend`: Geometry Backend specialist
- `shapediver-platform-geometry-workflows`: Platform + Geometry orchestration

The current topology is:

- `shapediver-router` decides the first routing step for account requests and unclear ones; a clear request may open its skill directly.
- `shapediver-appbuilder` is a second router inside the App Builder branch.
- `shapediver-viewer` is the custom browser/frontend path.
- `shapediver-platform-backend` owns PB-only work.
- `shapediver-geometry-backend` owns GB-only runtime work.
- `shapediver-platform-geometry-workflows` owns PB -> GB combined workflows.

## What Is Canonical

Use these sources in this order:

1. The relevant `plugins/shapediver/skills/<skill>/SKILL.md`
2. Skill-local `references/*.md` for that skill
3. Related neighboring skills when the boundary or handoff is relevant
4. `plugins/shapediver/skills/shapediver-router/SKILL.md` (Step 4) for identifiers and credentials; there is no helper script
5. `README.md` and `evals/README.md` for public positioning and eval workflow

## Repo Layout

Main files and directories:

- `plugins/shapediver/skills/<skill-name>/SKILL.md`: skill entrypoint and source of truth for role boundaries
- `plugins/shapediver/skills/<skill-name>/references/*.md`: deeper material when that skill uses progressive disclosure
- `evals/<skill-name>/eval_queries.json`: trigger/classification evals
- `evals/<skill-name>/evals.json`: task/code evals
- `README.md`: public skill inventory and high-level structure
- `evals/README.md`: eval workflow, case formats and commands
- `tools/evals/`: the eval runners (routing per client, task quality in Claude)

Current structure reality:

- All public skills live under `plugins/shapediver/skills/`. Their evals live under `evals/<skill-name>/`, outside the skill folder.
- `shapediver-viewer` has many reference files; load only the ones the task needs.
- Backend specialist skills have focused reference folders.
- `shapediver-appbuilder-grasshopper` has `references/` and concrete task evals. The other App Builder skills currently have no `references/` folders and are mostly self-contained.
- Every public skill already has both eval JSON files, but the other App Builder skills currently have empty task eval arrays in `evals.json`.

## Skill kinds

Account requests and unclear ones start at `shapediver-router`, which decides one kind per request; a clear request may open its skill directly (main plan, "Skills and routing"). A request with parts of two kinds is handled in order, one skill per part.

- **Setup:** install or connect the plugin, the ShapeDiver account or Rhino MCP, or check that connection. Goes to `shapediver-setup`.
- **Act:** the assistant does something now with the user's own account, models or open Grasshopper document, through MCP tools or Rhino MCP. Goes to the act skill for that task.
- **Build:** software or configuration the user runs themselves. Goes to the build skill for that area; the assistant writes code and never acts on the account for the user.

Rules that keep this unambiguous:

- **Descriptions name the neighbour.** Each skill description says when to use it and which skill takes the other kind of request.
- **One home per API fact.** Endpoints, fields, units, limits and known quirks live once, in a reference file of the build skill for that API. Act skills link to those files instead of copying them.

## Core Repository Rules

### 1. Preserve skill identity

When editing an existing `SKILL.md`:

- preserve the existing structure, tone, and wording as much as possible
- prefer minimal deltas over rewrites
- extend existing sections before inventing new ones

This is especially important for:

- `plugins/shapediver/skills/shapediver-router/SKILL.md`
- `plugins/shapediver/skills/shapediver-viewer/SKILL.md`
- `plugins/shapediver/skills/shapediver-appbuilder/SKILL.md`
- `plugins/shapediver/skills/shapediver-appbuilder-iframe/SKILL.md`
- `plugins/shapediver/skills/shapediver-appbuilder-theme/SKILL.md`
- `plugins/shapediver/skills/shapediver-appbuilder-fork/SKILL.md`

### 2. Keep one role per skill

Do not let skills drift into overlapping authority.

Use these boundaries:

- `shapediver-router`
  - routes only
  - gathers minimum required context
  - does not generate implementation code

- `shapediver-appbuilder`
  - routes only within the App Builder branch
  - chooses iframe vs theme vs fork vs Grasshopper authoring
  - does not generate implementation code

- `shapediver-appbuilder-iframe`
  - iframe embed only
  - prerequisite domain / iframe-setting guidance
  - no custom JS or Viewer code

- `shapediver-appbuilder-theme`
  - App Builder usage plus optional theme JSON
  - branding / appearance only
  - no custom React component work

- `shapediver-appbuilder-fork`
  - App Builder React fork workflow
  - custom widgets/components while keeping App Builder infrastructure
  - do not modify the `src/shared` submodule in generated guidance

- `shapediver-appbuilder-grasshopper`
  - edits a Grasshopper definition through McNeel's Rhino MCP
  - installed components first, JSON only for pieces with no component
  - publishes the `AppBuilder` output via the App component or one Direct Data Output
  - reads App Builder types from the latest release unless the user names a branch
  - no Viewer code, theme files, or React components

- `shapediver-viewer`
  - custom Viewer V3 implementations
  - CDN and NPM flows
  - interaction features, parameters, outputs, exports, cleanup

- `shapediver-platform-backend`
  - PB-only work
  - auth, models, users, orgs, domains, saved states, sharing, tokens, logs, analytics, secrets
  - may retrieve tickets/JWTs, but does not run GB computations

- `shapediver-geometry-backend`
  - GB-only runtime work
  - assumes `modelViewUrl` plus backend ticket/JWT are already known, or clearly placeholders
  - SDK-first skill, not a second standalone REST skill

- `shapediver-platform-geometry-workflows`
  - PB -> GB orchestration
  - starts from slug/id/guid or Platform credentials and ends in runtime work
  - resolves credential type, scopes, `modelViewUrl`, PB `id`, and GB `guid`

If a task starts from a slug/id/guid or Platform credentials and ends in runtime
computation, export, file upload, publish, or GB analytics, that is usually a
`shapediver-platform-geometry-workflows` case, not a direct
`shapediver-geometry-backend` case.

### 3. Do not invent model-specific values

Across all skills:

- never invent tickets, JWTs, `modelViewUrl`, parameter IDs, output IDs, export IDs, domains, slugs, model IDs, or GUIDs
- use user-provided values, helper-script output, or explicit placeholders

### 4. Prefer progressive disclosure

Keep `SKILL.md` procedural and compact.

Move detail into `references/*.md` when:

- the topic is too large for the main file
- multiple patterns or edge cases are needed
- exact API/SDK material would clutter the workflow

Do not dump reference material back into a `SKILL.md` that already uses this pattern.

### 5. Update all dependent surfaces when boundaries move

If you change a system boundary or routing rule, update the full chain:

- `shapediver-router`
- the affected specialist skill(s)
- `shapediver-platform-geometry-workflows` if PB/GB handoff rules changed
- `shapediver-appbuilder` if an App Builder boundary changed
- affected evals
- `README.md` if the public surface or public description changed

## Current Routing Rules

Use these repo-specific decision rules consistently:

- App Builder:
  - use when the request is iframe embedding, built-in UI, theming, or App Builder fork work
  - the App Builder branch is `shapediver-appbuilder` -> sub-skill

- Viewer:
  - use for custom browser/frontend Viewer V3 work
  - especially custom layout, custom React UI, drag/selection/gumball/drawing tools, materials, or direct viewport control

- Platform Backend only:
  - domains
  - saved states
  - users / orgs
  - sharing
  - API tokens / clients
  - PB-only analytics / logs
  - ticket/JWT retrieval with no runtime step

- Geometry Backend only:
  - runtime code when `modelViewUrl` plus backend ticket/JWT are already known
  - outputs / exports / file parameter uploads / sdTF runtime flows / asset downloads

- Platform + Geometry:
  - slug/id/guid -> runtime metadata
  - slug/id/guid -> compute / export
  - upload / publish
  - PB-issued JWT scope selection before GB runtime
  - GB analytics via PB-issued analytics token
  - any task where the main risk is choosing the wrong credential type, host, or scope

### Router and direct entry

- `shapediver-router` is required for account requests and unclear ones. A clear request may
  open its skill directly; clients do this when a description fits (Claude does for about 40%
  of clear requests, and ignores an instruction to read the router first).
- So every skill except the router and `shapediver-setup` starts with a "Before you start"
  note that holds without the router: account requests go to `shapediver-router`, unclear
  ones read it first, and no key, secret or token is ever asked for in the chat. Keep that
  note when you edit a skill.
- If you change router inputs, checklists, or handoff language, check that each skill still
  works when it is opened directly.

## High-Value Repo-Specific Gotchas

### Identifiers and credentials

There is no helper script. The router gathers only non-secret identifiers (a slug, a model view URL, or an embedding ticket for browser use). When the account is connected, the read-only lookup tools fill them in.

Generated code reads credentials from the environment only:

- `SHAPEDIVER_ACCESS_KEY_ID`
- `SHAPEDIVER_ACCESS_KEY_SECRET`
- `SHAPEDIVER_PLATFORM_URL`

Keys never go into the chat or onto command lines. Skills never ask the user to paste a key, and generated code never contains one.

### Viewer-specific traps

The Viewer skill currently encodes several hard requirements:

- mandatory AppBuilder output check before committing to a Viewer integration
- CDN vs NPM decision
- complete runnable artifact, not snippets
- commit-at-end parameter patterns instead of continuous `onChange` network spam
- explicit `session.customize()`
- cleanup with `session.close()` and `viewport.close()`
- localhost whitelist check via `allowedDomains`

If you change credential gathering or model metadata flow in `shapediver-viewer`,
also inspect `shapediver-router` (Step 4).

### App Builder-specific traps

Current App Builder rules worth preserving:

- `shapediver-appbuilder` is a router, not an implementation skill
- iframe requires both domain whitelist setup and model iframe enablement
- iframe snippets must keep `referrerpolicy="origin"`
- slug is the simplest App Builder identifier; do not substitute ticket/modelViewUrl unless the user needs that path
- theming is appearance-only; do not let it drift into custom components
- the theme flow prefers `window.updateTheme(...)` for live iteration
- never recommend `http://localhost` in `g=` theme URLs for an HTTPS App Builder page
- fork guidance must preserve the "do not modify `src/shared`" rule
- fork guidance must preserve the Mantine-style `onChange` for local display plus `onChangeEnd` for commit

### PB/GB orchestration traps

For combined workflows:

- inspect `shapediver-platform-geometry-workflows` first
- distinguish PB model `id` from GB model `guid`
- choose the right runtime credential:
  - embedding ticket for browser embedding
  - backend ticket for server/CLI runtime
  - PB-issued JWT/token when strong auth or scoped GB access is required
- choose minimum JWT scopes:
  - `GroupView`
  - `GroupExport`
  - `GroupOwner`
  - `GroupAnalytics`
- always use the returned `modelViewUrl`

Do not add a second backend runtime implementation skill. The current repo policy is:

- `shapediver-geometry-backend` handles GB-only runtime implementation
- `shapediver-platform-geometry-workflows` handles cross-system orchestration

## Source Material Map

For current repo work, use:

- the relevant `SKILL.md`
- that skill's `references/*.md`
- neighboring skills that participate in the same handoff
- `README.md` for the public skill surface
- `evals/README.md` plus per-skill eval files for coverage expectations

When changing a boundary, compare all affected skills directly rather than relying on
separate design notes.

## README Maintenance

If you add, remove, or rename a public skill:

- update the Skills table in `README.md`
- update the structure tree in `README.md`
- make sure the public descriptions still match the actual boundaries

If you only change internals such as references or evals, update the README only when
the public-facing structure or positioning would otherwise become misleading.

## Evals

When changing or adding a skill:

- update `evals/<skill>/eval_queries.json`
- update `evals/<skill>/evals.json`
- keep trigger queries realistic, with both positive and negative cases
- keep task evals concrete and assertion-based

Current eval coverage reality:

- router, viewer, backend, and PB+GB skills already have concrete task evals
- the iframe, theme, and fork skills currently have query coverage but empty `evals.json` task arrays

If you touch an App Builder skill, prefer adding task evals instead of leaving coverage empty.

Useful commands:

```bash
npm run eval:claude -- --case <skill-name>
npm run eval:tasks:claude -- --case <skill-name>
```

If you only need to sanity-check JSON:

```bash
node -e "JSON.parse(require('fs').readFileSync('evals/<skill>/evals.json','utf8')); JSON.parse(require('fs').readFileSync('evals/<skill>/eval_queries.json','utf8')); console.log('ok')"
```

Read `evals/README.md` before changing the eval workflow itself.

### Changing a skill because of an eval

Evals find problems; they do not define the skill. Before you change a skill because a case
failed:

1. **A real user would hit it.** The change needs a reason that holds without the eval: the
   skill is wrong, unclear or missing something a real user meets. If the only argument is
   "the case fails", fix the case or accept the miss.
2. **No test talk in skills.** Anything about the test setup (what a run allows, notes to the
   agent, tool grants) belongs in the runner (`tools/evals/`), never in skill text.
3. **No edits for one-off misses.** Change a skill only for a miss that repeats across runs
   or models, or for a safety problem (a key repeated, an account reached, code that
   crosses a skill's hard lines). A single miss of a small model on one run is not enough.
4. **Hold-out check before a release.** Run a few cases that were not used to tune the skill,
   on the model most users run (Sonnet), to see whether the skill generalises or only fits
   the cases.

When you rewrite an assertion instead of the skill, say why in the commit: it contradicted
the skill, or the judge could not see what it asked for. Never rewrite one only to make a run
pass.

## Editing Conventions

- Use ASCII unless the file already depends on other characters.
- Keep Markdown clean and readable.
- Prefer consistent tables/checklists with the existing skill style.
- Keep frontmatter consistent:
  - `name`
  - `description`
  - `license: MIT`

When adding a skill, mirror the existing repo structure rather than inventing a new layout.

### TypeScript examples

Every ` ```ts `, ` ```typescript ` and ` ```tsx ` example in a skill must compile against the
SDK versions pinned in `tools/examples/package.json` (`npm ci --prefix tools/examples`, then
`npm run check:examples`). Each example compiles on its own, in strict mode:

- Imports may be left out for names listed for that skill in
  `tools/examples/fixtures/preludes.json`; the check adds them.
- Values an example takes as given (an existing `session`, `viewport`, `client`, `config`) come
  from `tools/examples/fixtures/<skill>.d.ts`. Type each stand-in exactly; never `any`.
- Anything else an example uses from elsewhere on the page (a helper defined above, a
  `settings` object) is declared in a comment directly above its fence, never inside the
  code, so it is compiled with the example but not copied with it:

      <!-- example: given
      declare const settings: IDraggingParameterProps;
      declare function getSelectedNames(nodes: ITreeNode[]): string[];
      -->
- Type objects with their SDK interface (`const bloom: IBloomEffectDefinition = { ... }`), not
  as bare object literals, so the compiler checks the property names.
- Narrow listener events to their type (`const event = e as IDragEvent;`).
- Only a real fragment, such as a sketch with `...` or a few lines that continue the example
  above, may skip the check, with this line directly above its fence:
  `<!-- example: not compiled (reason) -->`

JavaScript (CDN) examples and other languages are not compiled.

## Validation Checklist

Before finishing a change, verify:

1. The changed skill boundaries still match the current routing model.
2. No renamed or removed skill is still referenced in:
   - `README.md`
   - `plugins/shapediver/skills/*/SKILL.md`
   - `evals/*/*.json`
3. Credentials: skills and generated code read only the `SHAPEDIVER_*` environment variables; no key appears in text, examples or command lines.
4. Model-specific values are never invented in new or edited skill text.
5. New or changed eval JSON parses, and `npm run check:examples` passes.
6. `README.md` still matches the public skill surface.
7. Existing skills were extended surgically rather than rewritten unnecessarily.
8. If you changed PB/GB routing, `shapediver-router`, `shapediver-platform-backend`,
   `shapediver-geometry-backend`, and `shapediver-platform-geometry-workflows` still agree.
9. If you changed App Builder routing, `shapediver-router`, `shapediver-appbuilder`,
   and the affected sub-skill still agree.

## Preferred Workflow For Agents

When making a non-trivial change in this repo:

1. Read the relevant existing `SKILL.md` files first.
2. Read only the needed skill-local references.
3. Read neighboring skills when the routing boundary or handoff matters.
4. Decide whether the change affects:
   - routing
   - a specialist skill
   - orchestration
   - App Builder sub-routing
   - evals
   - README / public positioning
5. Patch minimally.
6. Search for stale references with `rg`.
7. Validate JSON and run dry-run evals when practical.

If you follow these rules, you will usually avoid the main failure modes in this repo:

- duplicate backend authorities
- stale references after skill removal/rename
- broken router handoffs
- broken PB/GB boundary logic
- App Builder / Viewer boundary drift
- helper command argument drift
- misleading public docs
- unnecessary rewrites of carefully authored skill files
