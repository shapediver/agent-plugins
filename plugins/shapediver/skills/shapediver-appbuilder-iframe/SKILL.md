---
name: shapediver-appbuilder-iframe
description: >
  Use this skill when the user wants to embed a ShapeDiver App Builder
  configurator or model in their website with an iframe, the zero-code path: the
  iframe snippet, embedding domains, the model's iframe setting, and fixing a
  blank or refused iframe on WordPress, Squarespace, Shopify or any other page.
  Do NOT use this skill for colours, fonts, logo or layout of the App Builder;
  use `shapediver-appbuilder-theme`. Do NOT use this skill for custom React
  components in the App Builder; use `shapediver-appbuilder-fork`. If the App
  Builder option is not decided yet, use `shapediver-appbuilder`. Do NOT use
  this skill for custom Viewer code; use `shapediver-viewer`. Do NOT use this
  skill when the model needs strong authorization (a model token or JWT); use
  `shapediver-platform-geometry-workflows`. Do NOT use this skill when the user
  wants the assistant to look up or change their account now; use
  `shapediver-router`.
license: MIT
---

# ShapeDiver App Builder — Iframe Embedding

> **Before you start:** This skill is for code or configuration the user runs themselves.
> If the user wants you to do something in their ShapeDiver account now (list, inspect,
> compute, export, upload or publish their models), use `shapediver-router` instead and
> write no code unless they ask for it. If it is unclear which skill fits, read
> `shapediver-router` first. Never ask the user to paste a
> key, secret or token into the chat.

Follow every rule in this file exactly. Do not improvise or work around any constraint.

**Scope discipline:** Deliver only the iframe snippet and prerequisite instructions. Do not
add JavaScript, custom styling beyond width/height, or suggest alternative strategies
unless the user's requirements cannot be met by an iframe.

**Strong authorization:** this skill covers the plain embed only. If the user mentions strong
authorization, a model token or a JWT, use `shapediver-platform-geometry-workflows` instead: it
resolves the embedding ticket, the model token and `modelViewUrl` on the Platform, then hands
the page to `shapediver-viewer`.

---

## Workflow

Follow these steps in order.

### Step 1: Confirm Prerequisites with the User

Both prerequisites must be completed before the iframe will work. Walk the user through
each one.

1. **Embedding domains:** At least one domain must be listed in the "Global domains"
   for the account. Go to the [Settings page](https://www.shapediver.com/app/settings/domains) on
   shapediver.com to manage embedding domains.
   [Read more about embedding domains.](https://help.shapediver.com/doc/setup-domains-for-embedding)

2. **Allow iframe embedding for the model:** In the model's "Edit" page, find the "Iframe"
   section and check "Allow iframe embedding". Save changes.
   [Read more about iframe settings.](https://help.shapediver.com/doc/iframe-settings)

**Checkpoint:** The user has confirmed that both domain whitelisting and iframe embedding
are enabled. Do not proceed without this — the iframe will show a blank page or error.

This skill writes code and never reaches the account itself: do not run a script or API call
to check these settings, and do not ask for access keys or tokens. If the user wants an
automated check, that is separate code they run themselves; offer it through
`shapediver-platform-backend`.

### Step 2: Build the Iframe Snippet

If the user has not given the model's slug (or ticket + modelViewUrl), ask for it first and
tell them where to find it (below). You may explain the two settings from Step 1 in the same
reply, but write the snippet only once you have the slug; do not hand over a snippet with a
placeholder.

Generate the iframe tag with the user's slug or ticket + modelViewUrl.

```html
<iframe
  width="100%"
  height="480"
  src="https://www.shapediver.com/app/builder/v1/main/latest/?slug=YOUR_SLUG"
  referrerpolicy="origin"
  allowfullscreen
  allow="clipboard-write"
  style="overflow: hidden; border-width: 0;"
>
  <p>Your browser does not support iframes.</p>
</iframe>
```

Replace `YOUR_SLUG` with the model slug (e.g. `my-model-name`).

**Finding your slug:** Go to your model on shapediver.com. The slug is the URL identifier
shown in the model's URL.

**Alternative:** Instead of `slug`, you can use `ticket` and `modelViewUrl` URL parameters
to reference the model (requires "Allow direct embedding" in the Developers section).

**Checkpoint:** The snippet contains the user's actual slug (or ticket + modelViewUrl), never
a placeholder. Without the slug, you asked for it instead of writing the snippet.

### Step 3: Add URL Parameters (if requested)

Only if the user needs initial parameter values, a theme, model state, or other options.
Append these to the iframe `src` URL as query string parameters:

| Parameter                 | Description                                                                                |
| :------------------------ | :----------------------------------------------------------------------------------------- |
| `slug`                    | The model's URL identifier (simplest method).                                              |
| `ticket` + `modelViewUrl` | Alternative to slug; requires direct embedding enabled.                                    |
| `g`                       | URL to a theme JSON file for customizing appearance and behavior.                          |
| `modelStateId`            | ID of a model state to load initially.                                                     |
| `context`                 | Contextual info passed to the Grasshopper model (e.g., `cart`, `order`).                   |
| `_{PARAM_NAME}`           | Set initial parameter values by prefixing the parameter name with `_` (e.g., `_Width=10`). |
| `trackingDomain`          | Domain for web analytics tracking via plausible.io.                                        |

**Checkpoint:** All user-requested parameters are included in the URL. No parameters were
added that the user didn't ask for.

### Step 4: Deliver

Hand the user the complete, ready-to-paste HTML snippet.

**Checkpoint — exit criteria (all must be true):**

- Prerequisites (domain + iframe setting) have been confirmed or flagged.
- The snippet is complete HTML — not a fragment requiring surrounding code.
- `referrerpolicy="origin"` is present.
- The slug or ticket values are the user's actual values, never placeholders; without them,
  the answer asks for the slug.

---

## Anti-Rationalization Table

| You will think…                                                                    | Why it is wrong                                                                                                                    |
| :--------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| "I'll give them the iframe tag first and mention domain setup later."              | Without domain whitelisting, the iframe loads blank. Prerequisites must be confirmed before the snippet is useful.                 |
| "The `referrerpolicy` attribute is optional — most browsers don't need it."        | Some browsers silently block the iframe without it. Always include `referrerpolicy="origin"`.                                      |
| "I'll wrap the iframe in a JavaScript loader for better UX."                       | The user asked for an iframe embed — zero code. Adding JavaScript violates scope discipline and creates maintenance burden.        |
| "I'll use the ticket + modelViewUrl instead of the slug since it's more flexible." | Slug is simpler and doesn't expose credentials. Only use ticket + modelViewUrl if the user explicitly asks or doesn't have a slug. |

---

## App Builder Versioning

The URL `https://www.shapediver.com/app/builder/v1/main/latest/` always uses the latest release.
To lock to a specific version, replace `latest` with the version number
(e.g., `https://www.shapediver.com/app/builder/v1/main/1.0.12/`). Check the browser console for
the current version (`ShapeDiver App Builder SDK vX.Y.Z`).

---

## Gotchas

- **Domain setup is required BEFORE the iframe will work.** Without adding your domain to
  the account's "Global domains" list, the iframe will load blank or show an error.
- **Allow iframe embedding must be checked** on the model's Edit page. This is a separate
  setting from domain whitelisting.
- The `referrerpolicy="origin"` attribute is required — without it, the iframe may fail to
  load on some browsers.
- The `allow="clipboard-write"` attribute is needed for App Builder's copy-to-clipboard
  features. Without it, clipboard operations will silently fail in some browsers.
- The slug is NOT the ticket or modelViewUrl. It's the URL identifier from shapediver.com.
  However, `ticket` + `modelViewUrl` can also be used as URL parameters if direct embedding
  is enabled.
