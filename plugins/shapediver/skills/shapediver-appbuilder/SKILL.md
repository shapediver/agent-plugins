---
name: shapediver-appbuilder
description: >
  Use this skill when the user wants a ShapeDiver App Builder app, the
  ready-made configurator UI, and has not picked how yet: an iframe embed, a
  custom theme, a fork of the open-source React app, or authoring the app in
  Grasshopper. It picks one of `shapediver-appbuilder-iframe`,
  `shapediver-appbuilder-theme`, `shapediver-appbuilder-fork` or
  `shapediver-appbuilder-grasshopper`; the last is the act skill of the family,
  because the assistant edits the open Grasshopper document itself. Activate
  when the user mentions the App Builder or asks which App Builder option fits.
  Do NOT use this skill for custom Viewer V3 code with full control over layout
  and interactions; use `shapediver-viewer`. Do NOT use this skill when the user
  wants the assistant to add or change App Builder widgets in the open
  Grasshopper file now; use `shapediver-appbuilder-grasshopper`. Do NOT use this
  skill when the user wants the assistant to look up or change their account
  now; use `shapediver-router`.
license: MIT
---

# ShapeDiver App Builder

> **Before you start:** This skill is for code or configuration the user runs themselves.
> If the user wants you to do something in their ShapeDiver account now (list, inspect,
> compute, export, upload or publish their models), use `shapediver-router` instead and
> write no code unless they ask for it. If it is unclear which skill fits, read
> `shapediver-router` first. Never ask the user to paste a
> key, secret or token into the chat.

You are guiding the user to the right App Builder strategy. Ask clarifying questions
if the intent is not clear, then hand off to the correct skill.

**Scope discipline:** This skill only routes. Do not write implementation code here — hand
off to the correct sub-skill. Do not suggest the Viewer API unless the user's requirements
cannot be met by any App Builder strategy.

---

## Workflow

Follow these steps in order.

### Step 1: Determine Sub-Strategy

Use the decision guide below. If the user's intent clearly maps to one strategy,
confirm it directly. If ambiguous, ask.

| Strategy        | Customization | Best For                                                          | Skill                          |
| :-------------- | :------------ | :---------------------------------------------------------------- | :----------------------------- |
| **Iframe**      | 1/5           | Fastest path. Paste an iframe snippet, done.                      | `shapediver-appbuilder-iframe` |
| **App Builder** | 2/5           | Use the App Builder directly, optionally with a custom theme.     | `shapediver-appbuilder-theme`  |
| **Fork**        | 3/5           | Custom React components while keeping App Builder infrastructure. | `shapediver-appbuilder-fork`   |
| **Grasshopper** | Authoring     | Build or change the app skeleton in Grasshopper with App Builder components, through Rhino MCP. | `shapediver-appbuilder-grasshopper` |

**Decision guide:**

- "I just want my model on a page" → **Iframe**.
- "I want to match my brand (colors, fonts, logo)" → **App Builder + Theme**.
- "I need custom panels, components, or backend integrations" → **Fork**.
- "I want to build or change the App Builder app (containers, widgets, toolbar, parameter
  controls) inside Grasshopper, with Rhino open" → **Grasshopper**. This authors the
  app inside the model. If the user also needs iframe embedding or a theme, finish the
  Grasshopper work first, then return here for the delivery strategy.
- Need arbitrary programmatic control of the viewport, custom materials, or a custom layout
  and interaction model? → The App Builder is not the right path. Use the
  `shapediver-viewer` skill instead. Camera movements alone do not need the Viewer: the App
  Builder has camera actions (animate, assign, set, reset, zoom to), and
  the Grasshopper plugin has a Camera Action component (1.34 and newer). A fork can also
  use the Viewer infrastructure for what those do not cover.

**Checkpoint:** You have identified exactly one sub-strategy and confirmed it with the user.

### Step 2: Gather Information

Collect the required information for the chosen strategy before handing off.

#### Iframe

- [ ] **Slug or full App Builder URL** (e.g., `https://www.shapediver.com/app/builder/v1/main/latest/?slug=my-model`).
      Alternatively, the model can be referenced via `ticket` + `modelViewUrl` URL parameters,
      or via a theme JSON file using the `g` parameter.

#### App Builder (with optional theme)

- [ ] **Slug or full App Builder URL** (or `ticket` + `modelViewUrl`).
- [ ] For themes: branding requirements (colors, fonts, logo).
      The theme JSON file can also define which model to load via a `sessions` property
      (containing a `slug`, or `ticket` + `modelViewUrl`), avoiding the need for URL parameters.

#### Fork

- [ ] **Slug or full App Builder URL** (or `ticket` + `modelViewUrl`).
- [ ] Description of custom UI components or backend integrations needed.

#### Grasshopper

- [ ] Rhino is open and McNeel's Rhino MCP is connected (the sub-skill checks this).
- [ ] Description of the app to build: containers, widgets, which parameters to expose.
- [ ] Whether the user names `staging` or `development` as the App Builder ref. Otherwise
      the latest release is used. No slug is needed to author the definition.

**Checkpoint:** All required items for the chosen strategy are collected.

### Step 3: Hand Off

Read the corresponding skill before writing any code:

- **Iframe:** Read `shapediver-appbuilder-iframe`.
- **App Builder (with optional theme):** Read `shapediver-appbuilder-theme`.
- **Fork:** Read `shapediver-appbuilder-fork`.
- **Grasshopper:** Read `shapediver-appbuilder-grasshopper`.

**Checkpoint:** You have read the sub-skill file and are now following its workflow.

---

## Anti-Rationalization Table

| You will think…                                              | Why it is wrong                                                                                                                         |
| :----------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| "They said 'embed' so it's definitely iframe."               | "Embed" can also mean themed App Builder or fork deployed to their domain. Confirm the sub-strategy before handing off.                 |
| "I'll just suggest Fork since it covers everything."         | Fork requires cloning a repo, managing a submodule, and running a dev server. If the user only needs branding, a theme JSON is simpler. |
| "I know enough to write code without reading the sub-skill." | Each sub-skill has specific rules and gotchas. Skipping the read produces code that violates them.                                      |

---

## Gotchas

- The App Builder is NOT the Viewer API. If the user asks for arbitrary programmatic viewport
  control, custom materials, or a custom layout, they need the `shapediver-viewer` skill
  instead. Camera actions, selection and drawing tools ARE supported via App
  Builder components and actions; do not redirect a camera-only requirement to the Viewer.
- The slug is the simplest way to reference a model, but `ticket` + `modelViewUrl` URL
  parameters or a theme JSON `sessions` property also work. The slug is NOT the same as
  the ticket or modelViewUrl used by the Viewer API.
- Theme customization only covers branding (colors, fonts, logo). If the user needs custom
  React components or new UI panels, they need the Fork strategy.
