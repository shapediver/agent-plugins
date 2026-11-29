---
name: shapediver-appbuilder-fork
description: >
  Use this skill when the user wants to fork the open-source ShapeDiver App
  Builder React app and run their own copy: adding custom React components or
  panels, adding their own App Builder widget types, integrating their own
  backend services or a checkout, or heavily changing the parameter layout
  while keeping App Builder's session handling. Covers repository structure,
  the widget registry, Mantine UI conventions, parameter commit patterns, and
  the boundary between forking and the Viewer V3 API. Do NOT use this skill for
  colours, fonts, logo or other branding without custom components; use
  `shapediver-appbuilder-theme`. Do NOT use this skill for embedding an
  unchanged App Builder app in a website; use `shapediver-appbuilder-iframe`.
  If the App Builder option is not decided yet, use `shapediver-appbuilder`.
  Do NOT use this skill when the user wants the assistant to look up or change
  their account now; use `shapediver-router`.
license: MIT
---

# ShapeDiver App Builder — Open-Source Fork

> **Before you start:** This skill is for code or configuration the user runs themselves.
> If the user wants you to do something in their ShapeDiver account now (list, inspect,
> compute, export, upload or publish their models), use `shapediver-router` instead and
> write no code unless they ask for it. If it is unclear which skill fits, read
> `shapediver-router` first. Never ask the user to paste a
> key, secret or token into the chat.

Follow every rule in this file exactly. Do not improvise or work around any constraint.

**Scope discipline:** Only modify or create files directly related to the user's request, in
the app's own code (`src/` outside `src/shared`). Do not modify the `src/shared` submodule
unless the user has chosen Strategy C in Step 3. Do not refactor existing App Builder code.

Fork the App Builder when you need custom React components but still want the App Builder's
session management, parameter routing, model state handling, and responsive layout.

---

## Workflow

Follow these steps in order.

### Step 1: Set Up the Development Environment

The App Builder lives in two repositories: [AppBuilderSdk](https://github.com/shapediver/AppBuilderSdk)
(the app) and [AppBuilderShared](https://github.com/shapediver/AppBuilderShared) (hooks, stores,
components and the App Builder JSON types), included as a git submodule at `src/shared`.

Ask the user which ref to build on. Default to the latest release tag (`AppBuilderMain@<version>`,
the same as `master`); use `development`, the default branch, only when the user asks for it.

```bash
git clone --recurse-submodules https://github.com/shapediver/AppBuilderSdk.git
cd AppBuilderSdk
git checkout <release tag> && git submodule update --init
pnpm i
pnpm start
```

- Use Node.js 24 (the version the repository's own CI uses) and pnpm.
- `pnpm i` also downloads a Chromium for the Playwright tests; say so before running it.
- `pnpm start` runs the Vite dev server on port 3000 (`http://127.0.0.1:3000`).

**Checkpoint:** The dev server starts and loads the App Builder at port 3000.

### Step 2: Understand the Architecture

Read these before writing any custom component:

**App-owned code** (yours to change), in `src/` outside `src/shared`:

| File | Role |
| :-- | :-- |
| `src/AppBuilderRoot.tsx` | Entry point. Builds the component context (`IComponentContext`) with the widget, action and parameter registries and renders `<RootComponent componentContext={...}>`. |
| `src/AppBuilderBase.tsx` | Mantine provider, `useCustomTheme()`, and `<AppBuilderPage />`. |
| `src/pages/` | Example pages that use the shared hooks directly. |

**Shared code** (`src/shared`, imported as `@AppBuilderLib/...`), Feature-Sliced Design:

| Path | Contents |
| :-- | :-- |
| `features/appbuilder/config/appbuilder.ts` | App Builder JSON types: `IAppBuilderWidget`, `AppBuilderWidgetType`, `is*Widget` guards |
| `features/appbuilder/config/appbuildertypecheck.ts` | zod validator for the App Builder JSON |
| `features/appbuilder/config/ComponentContext.types.ts` | `IComponentContext`: the registries a host app fills |
| `widgets/appbuilder/ui/AppBuilderWidgetsComponent.tsx` | Renders widgets: registry entries first, then built-in widgets |
| `entities/session/model/useShapeDiverStoreSession.ts` | Viewer sessions (zustand store) |
| `entities/viewport/model/useShapeDiverStoreViewport.ts` | Viewports (zustand store) |
| `entities/parameter/model/useShapeDiverStoreParameters.ts` | Parameters and exports (zustand store) |
| `pages/templates/` | Page templates (`appshell` default, `grid`) |

Paths move between releases. Confirm each one at the chosen ref before using it.

**Key facts:**

- **Mantine** is the UI library, **Vite** the build tool, **zustand** the state library.
- The UI renders from the `AppBuilder` JSON output of the Grasshopper model.
- Parameter components commit once at the end of an interaction: `onChange` updates local
  display state, `onChangeEnd` commits (as the built-in `ParameterSliderComponent` does).

  Wrong: `<Slider onChange={(v) => commitParam(p.id, v)} />` — commits on every drag movement
  Correct: `<Slider onChange={(v) => setLocal(v)} onChangeEnd={(v) => commitParam(p.id, v)} />` — commits once at end

**Checkpoint:** You have reviewed `src/shared` at the chosen ref and identified existing hooks
and components relevant to the user's request. You are reusing existing abstractions, not
reinventing them.

### Step 3: Choose the Strategy

| The user wants | Strategy | Touches `src/shared`? |
| :-- | :-- | :-- |
| A custom panel, overlay, header, checkout or page | **A: app component** | No |
| A new kind of element inside the App Builder layout, driven by the `AppBuilder` JSON | **B: registered widget** | No |
| A new widget type that the shared validator must accept, a new page template, or a change to shared behaviour | **C: change the shared code** | Yes, only after the user agrees |

**Strategy A: app component.**

1. Create the component in app code, for example `src/components/MyPanel.tsx`. Use the shared
   stores and hooks through `@AppBuilderLib/...`.
2. Mount it in `src/AppBuilderBase.tsx` around or next to `<AppBuilderPage />`, or in a page
   under `src/pages/`.
3. For theming, read props with Mantine's `useProps("MyPanel", defaults, props)`. The user can
   then set `theme.components.MyPanel.defaultProps` in the theme JSON without code changes.

**Strategy B: registered widget.** The widget registry in `src/AppBuilderRoot.tsx` is checked
before the built-in widgets, so a fork adds widget types without editing `src/shared`:

<!-- example: not compiled (sketch of two files with elided entries) -->
```tsx
// src/widgets/MyWidget.tsx
export default function MyWidget({namespace, ...props}: {namespace: string; [key: string]: unknown}) {
	// Validate props here (for example with a local zod schema); the shared validator never sees them.
	return <div>...</div>;
}

// src/AppBuilderRoot.tsx: add an entry; keep every existing entry
widgets: {
	attributeVisualization: { ... },   // existing: shared code reads this entry directly
	sceneTreeExplorer: { ... },        // existing
	myWidget: {
		isComponent: (w) => (w.type as string) === "myWidget",
		component: MyWidget,
	},
},
```

1. Write the component and register it as above. Never remove or replace the existing
   `attributeVisualization` entry; shared code dereferences it and fails without it.
2. The Grasshopper model emits `{ "type": "myWidget", "props": { ... } }` in its `AppBuilder`
   output. Tell the user that only their fork renders this type; the hosted App Builder ignores it.
3. **Validation.** The shared validator accepts only its own widget types. With
   `VITE_VALIDATE_SETTINGS=true` (set in `.env.example`), a custom type makes the whole layout
   fail with "App Builder layout invalid". Tell the user: a registered widget needs
   `VITE_VALIDATE_SETTINGS` unset or `false` in `.env` and in their build; strict validation of a
   custom type needs Strategy C. Let the user decide; do not change `.env` silently.

**Strategy C: change the shared code.** Only when the user explicitly chooses it after you
explain the cost. Never commit inside `src/shared` of the upstream submodule: that creates a
commit nobody else can fetch. Instead, offer one of:

- **Upstream pull request** to AppBuilderShared (preferred when the change is generally useful).
  The App Builder README lists this as the way to contribute new widgets.
- **Fork AppBuilderShared** too, point the submodule at the fork
  (`git submodule set-url src/shared <fork URL>`), commit in the fork first and then the new
  submodule pointer in AppBuilderSdk, and rebase the fork on upstream when updating.

For a new widget type with validation, extend `AppBuilderWidgetType` and `IAppBuilderWidget` in
`features/appbuilder/config/appbuilder.ts`, the zod union in `appbuildertypecheck.ts`, and render
it through the registry (Strategy B) or in `AppBuilderWidgetsComponent`.

**Checkpoint:** The strategy is chosen; for Strategy C the user has agreed. The custom component
uses existing stores and hooks from `src/shared`, and parameter commits use `onChangeEnd`.

### Step 4: Verify and Deliver

Build and test the result: `pnpm start` for the dev server, `pnpm build` for a production build
(it runs `tsc`, which also checks `src/shared`).

**Checkpoint — exit criteria (all must be true):**

- The dev server starts and `pnpm build` passes.
- The custom component renders and behaves as the user requested.
- Parameter commits fire once at interaction end, not continuously.
- No files outside the user's request were modified.
- `src/shared` is unchanged, unless the user chose Strategy C, in which case the change lives in
  the user's AppBuilderShared fork or an upstream pull request.
- For Strategy B, the user knows how `VITE_VALIDATE_SETTINGS` affects their widget.

### Step 5: Verify Domain Whitelisting

The dev server runs at `http://127.0.0.1:3000`. Ask the user whether `localhost:3000` or
`127.0.0.1:3000` is among the embedding domains; do not check it through the API yourself.

If it is not, inform the user that they need to add `localhost:3000` (or
`127.0.0.1:3000`) to the model's embedding domains at
https://www.shapediver.com/app/settings/domains before the app will work locally —
otherwise session creation will fail with HTTP 403.

**Checkpoint:** The dev server port matches a whitelisted domain, or the user has been
informed about the domain whitelisting requirement.

---

## Anti-Rationalization Table

| You will think… | Why it is wrong |
| :-- | :-- |
| "I'll write my own session management hook — it's simpler." | `useShapeDiverStoreSession` already handles this. Reinventing it introduces bugs and diverges from upstream updates. |
| "I'll use `onChange` to commit slider values since Mantine supports it." | Mantine's `onChange` fires on every drag movement. Use `onChange` for display + `onChangeEnd` for commit — this is the App Builder's own pattern. |
| "I need to edit the shared types to add my widget." | Register it in `src/AppBuilderRoot.tsx` (Strategy B). Edit shared code only with Strategy C, after the user agrees. |
| "The layout fails validation; I'll turn validation off quietly." | Explain the trade-off and let the user decide (Step 3, Strategy B). |
| "I'll replace the widgets map with my own." | Keep the existing entries; shared code reads `attributeVisualization` directly. |
| "This would be easier with the Viewer API directly." | The fork gives you session management, parameter routing, and responsive layout for free. |

---

## When to Fork vs. When to Use Viewer 3 API

- **Fork** when you want custom React components but still want the App Builder's session
  management, parameter routing, model state handling, and responsive layout.
- **Viewer 3 API** (see the `shapediver-viewer` skill) when you need complete control over the
  viewport, camera, materials, interaction features, or a non-React stack.
