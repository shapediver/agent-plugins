# ShapeDiver Platform Backend Concepts

Read this reference when the user needs conceptual guidance, resource selection, auth
reasoning, or boundary clarification between the Platform Backend, Geometry Backend, and
Viewer/App Builder layers.

## Mental Model

The ShapeDiver Platform Backend is the control plane for ShapeDiver. It manages account,
ownership, access, metadata, settings, and authorization flows. It does not execute
Grasshopper computations itself.

Use the Platform Backend for:

- users and profile/account settings,
- organizations and membership,
- models and model metadata,
- sharing, link sharing, and tags,
- embedding domains,
- saved states,
- API clients and API access keys (see "API clients and access keys" below),
- credit metrics and notifications,
- retrieving the tickets or JWT-style tokens needed to access Geometry Backend systems.

What this plugin leaves out (payments, secrets, platform administration, system-only
operations) is listed once, in "Out of Scope for This Plugin" in
[../SKILL.md](../SKILL.md).

Use the Geometry Backend for:

- sessions,
- parameter customization,
- outputs,
- exports,
- file parameter uploads,
- runtime model computation.

Use the Viewer API for:

- browser rendering,
- browser interaction,
- frontend configurator behavior.

## System Boundaries

- Platform Backend: account/model/domain/token/settings management.
- Geometry Backend: computation runtime and session-based model execution.
- Viewer/App Builder: frontend/browser integrations that consume model credentials.

Rule of thumb:

- If the user needs to manage a resource or obtain credentials, stay on the Platform
  Backend.
- If the user needs to run a model, move to the Geometry Backend.
- If the user needs a browser configurator, move to the Viewer or App Builder.

## Base URLs And API Surfaces

Default public deployment:

- Platform root: `https://app.shapediver.com`
- OAuth: `https://app.shapediver.com/oauth/...`
- Platform REST: `https://app.shapediver.com/api/v1/...`
- Webhooks: `https://app.shapediver.com/webhook/v1/...`
- Swagger UI: `https://app.shapediver.com/api/documentation`
- OpenAPI JSON: `https://app.shapediver.com/docs?api-docs.json`

Enterprise or dedicated deployments can use a different Platform root. Do not hard-code
`app.shapediver.com` when the user provides another Platform URL.

## Authentication Model

Use `POST /oauth/token` to obtain the Platform bearer token (password grant with an access
key, refresh token, or authorization code). Headers, base paths and credential boundaries are
defined in [auth-and-credentials.md](auth-and-credentials.md).

Keep these distinctions straight:

- API clients: OAuth client definitions and related client behavior.
- API tokens / access keys: user-owned credentials used to authenticate to the Platform.
- Platform bearer token: authorizes Platform Backend calls only.
- Geometry Backend ticket and JWT/model token: Geometry Backend credentials, never Platform
  credentials.

### API clients and access keys

Users create access keys themselves under Settings > Developers on shapediver.com. The secret
is shown once and goes straight into their secret store or environment. Do not generate code
that creates API tokens: the `key_secret` in the response would pass through a terminal, a log
or the chat.

Scopes of an access key are hyphenated strings such as `models-read`, `models-write` and
`models-full` (SDK enum `SdPlatformApiTokenScopes`). The `/api/v1/apitokens` endpoints (create,
query, get, patch, delete) are not available to limited API tokens: the Platform requires a
session or a full user token. Code that authenticates with a limited access key cannot call
them; send the user to Settings > Developers instead. Recommend least-privilege scopes and an
expiry when advising on access keys.

## Core Entities

### Users

Users own models, access keys, API clients, refresh tokens and domains. Profile
visibility affects what other users can discover and can alter effective model visibility.

### Organizations

Organizations manage shared ownership and policy:

- membership and roles,
- org-level domains,
- org-level sharing controls,
- strong authorization policies,
- default backend selection,
- optional visibility filtering via tags or teams.

Joining an organization can transfer ownership and control of user data to that
organization.

### Backend Systems

A backend system is the Geometry Backend environment hosting the model. Important field:
`backend_system.model_view_url` (how to choose the host: see "`modelViewUrl` selection" in the
Geometry Backend [auth-and-credentials.md](../../shapediver-geometry-backend/references/auth-and-credentials.md)).
Backend selection affects future uploads, not migration of existing models. Reading it through
the model's `backend_system` embed is in scope; managing backend systems is not.

### Models

Platform models connect platform metadata to hosted Grasshopper definitions. Important
embedded or related fields include:

- `slug`, `guid`, `id`,
- `visibility` and `visibility_nominal`,
- `backend_system`,
- `ticket`,
- `backend_ticket`,
- `author_ticket`,
- `accessdomains`,
- `global_accessdomains`,
- `use_global_accessdomains`,
- `backend_access`,
- `require_token`,
- `allow_direct_embedding`,
- `link_sharing_slug`,
- `saved_states`,
- `organization`,
- `tags`.

### Domains

Domains whitelist where embedding is allowed. This is the one place that defines the matching
rules (source: the ShapeDiver help page on embedding domains):

- enter the hostname without a scheme, including a non-standard port,
- a stored registrable domain allows that host and the same host with one leading `www` label,
  including multi-label public suffixes (`example.co.uk` allows `www.example.co.uk`),
- a stored subdomain (`sub.example.com`) does not allow `www.sub.example.com`, and a stored
  `www` host does not allow the apex,
- every other subdomain needs its own entry (`example.com` does not allow `blog.example.com`),
- matching ignores letter case,
- localhost entries are allowed,
- `*.local` and `*.localhost` entries do not count against quota.

### Saved States

Saved States are first-class Platform objects for stored parameter/viewer snapshots with
CRUD and sharing support.

Do not confuse them with Model States. Model States are a separate feature and are not the
same resource as Saved States.

### Sharing, Tags, Metrics

Platform resources also cover:

- direct model sharing,
- link sharing via `link_sharing_slug`,
- tags for organization and filtering,
- credit metrics and notifications.

## Model Developer Settings

Three model-level developer settings matter often:

- Direct embedding: enables browser embedding and exposes an embedding ticket plus
  `modelViewUrl`.
- Backend access: enables server-side/headless access and exposes a backend ticket plus
  `modelViewUrl`.
- Strong authorization: requires an additional Geometry Backend JWT/token beyond the
  ticket.

When a user or organization forces strong authorization, model-level opt-out is not
available.

## Geometry Backend Bridge

The Platform Backend is often used to obtain Geometry Backend credentials: the tickets on a
model (kinds and lifecycle: Geometry Backend
[auth-and-credentials.md](../../shapediver-geometry-backend/references/auth-and-credentials.md)),
a JWT/model token ([model-tokens.md](model-tokens.md)) and the host (`model_view_url`).

Relevant token endpoints:

- `POST /api/v1/tokens` (model tokens),
- `POST /api/v1/users/{user_id}/token` and `POST /api/v1/organizations/{organization_id}/token`
  (analytics tokens for the user's own account and organisations).

## Query, Filter, And Pagination Model

Many collection endpoints use `POST .../query` with a JSON body instead of `GET` query
strings.

Common request fields:

- `filters`
- `sorters`
- `embed`
- `limit`
- `strict_limit`
- `offset`

Filter keys often include operator suffixes such as:

- `[=]` exact match (a key without a suffix also matches exactly)
- `[!=]` not equal
- `[%]` substring match with `%` wildcards, for example `"%chair%"`
- `[,]` one-of/list membership (the value is an array); `[!,]` not in the list
- `[?]` has value
- `[!?]` missing value
- `[<]`, `[<=]`, `[>]`, `[>=]` range comparisons; dates such as `created_at` are Unix seconds

Join keys with `|` for OR, with one value per key: `"user_id[=]|organization_id[=]": [USER_ID, ORG_ID]`.
An unknown operator, such as `[:]`, makes the Platform answer HTTP 500, not 400, so a 500 on a `.../query` call is a reason to check the filter keys first.
`models/query` returns other users' models too when it has no owner filter; filter on `user_id` (and `organization_id`) to list a user's own models.

Treat `next_offset` as opaque. Feed it back unchanged for the next page instead of trying
to interpret it as an integer.

## Common Failure Modes

- Using a Platform bearer token as a Geometry Backend session credential.
- Sending a Geometry Backend ticket to Platform endpoints.
- Hard-coding `https://app.shapediver.com` when the user is on a dedicated deployment.
- Omitting `X-ShapeDiver-Client` on protected Platform requests.
- Assuming embed fields are present without requesting them.
- Treating `visibility` and `visibility_nominal` as the same thing.
- Assuming public model visibility bypasses user or organization policy.
- Treating Saved States and Model States as the same feature.
- Generating code that creates API tokens, or calling `/api/v1/apitokens` with a limited access key.
