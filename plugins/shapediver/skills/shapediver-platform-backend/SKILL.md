---
name: shapediver-platform-backend
description: >
  Use this skill when the user wants code, scripts or REST calls they run
  themselves against the ShapeDiver Platform API or
  `@shapediver/sdk.platform-api-sdk-v1`: authentication with access keys from
  `SHAPEDIVER_*` environment variables or OAuth clients; listing, searching or
  updating models, users, organisations, domains, saved states, sharing, tags,
  API clients and listing API tokens, credit metrics and notifications;
  embedding and backend tickets; and Geometry Backend token requests. Do NOT use
  this skill for Geometry Backend sessions, computations, exports or computation
  logs; use `shapediver-geometry-backend`, or
  `shapediver-platform-geometry-workflows` when code continues into them from
  the Platform. Do NOT use it for connecting the account to the assistant; use
  `shapediver-setup`. Do NOT use it when the assistant should list or inspect
  models now (`shapediver-models`) or analyse usage or credits now
  (`shapediver-model-insights`). For other account changes now, use
  `shapediver-router`.
license: MIT
---

# ShapeDiver Platform Backend API And SDK

> **Before you start:** This skill is for code or configuration the user runs themselves.
> If the user wants you to do something in their ShapeDiver account now (list, inspect,
> compute, export, upload or publish their models), use `shapediver-router` instead and
> write no code unless they ask for it. If it is unclear which skill fits, read
> `shapediver-router` first. Never ask the user to paste a
> key, secret or token into the chat.

This is the Platform Backend implementation skill. Use it to generate correct Platform SDK
or REST code for auth, models, domains, saved states, sharing, tokens, analytics, and
other PB resources.

## Scope And Non-Goals

Stay on the PB side:

- authentication,
- models and model metadata,
- domains,
- saved states,
- sharing,
- API clients and API tokens (inspect and manage; users create access keys themselves),
- credit metrics and notifications,
- ticket or JWT issuance for downstream GB use.

Do not use this skill for GB session creation, output/export computation, GB file uploads,
browser Viewer/App Builder code, or Grasshopper authoring.

If the user asks the Platform Backend to compute, export or run a model, say so first, in
plain words: the Platform API manages models and accounts and issues tickets and JWTs, but it
does not compute; computation runs on the Geometry Backend. Then hand over to
`shapediver-platform-geometry-workflows`, or to `shapediver-geometry-backend` when
`modelViewUrl` and a backend ticket or JWT are already known. Never invent a Platform endpoint
or SDK method that computes.

### Out Of Scope For This Plugin

This is the one list of Platform areas the plugin does not offer. Do not present any of them as
available, do not generate code for them, and do not list their SDK resources as options. If the
user asks, say it is outside this plugin and point to the ShapeDiver dashboard or documentation.

- Payments and billing (`client.chargebee`).
- User secrets and organisation secrets (`client.userSecrets`, `client.organizationSecrets`).
- Platform administration: creating, changing, deleting or querying backend systems and
  minting backend-system tokens (`client.backendSystem`, `/api/v1/backendsystems/...`, scope
  `backendsystems-full`). To learn a model's Geometry Backend host, embed `backend_system` on
  the model or use `model_view_url` from a model token.
- Endpoints that only ShapeDiver's own systems call: the webhook receivers
  `POST /webhook/v1/chargebee_event`, `/webhook/v1/model_message` and `/webhook/v1/notifications`
  (the SDK's `chargebeeEvent`, `modelMessage` and `notification` methods use system
  credentials), and the Geometry Backend operations restricted to the backend subject (see
  "Subject-restricted operations" in the Geometry Backend
  [auth-and-credentials.md](../shapediver-geometry-backend/references/auth-and-credentials.md)).
  Only the user webhook triggers (`modelComputation`, `modelExport`) are in scope.
- `client.httpLogs` and `client.jobLogs`: the public Platform API specification documents no
  such endpoints and no caller or scope rules, so their availability to users is unverified.
- Creating API tokens in code (see "API clients and access keys" in
  [references/platform-backend-concepts.md](references/platform-backend-concepts.md)).

Routing rules:

- PB resolution plus GB runtime: `shapediver-platform-geometry-workflows`
- already has `modelViewUrl` plus backend ticket/JWT: `shapediver-geometry-backend`
- browser UI or embedding implementation: `shapediver-viewer` or `shapediver-appbuilder*`

## Canonical Package, Import, And Client Rules

Preferred SDK package:

- `@shapediver/sdk.platform-api-sdk-v1`

Install:

```bash
npm i @shapediver/sdk.platform-api-sdk-v1
```

Canonical imports:

```ts
import { create, SdPlatformSortingOrder, SdPlatformModelGetEmbeddableFields, SdPlatformModelQueryEmbeddableFields, SdPlatformModelTokenScopes, isPBValidationResponseError, isPBForbiddenResponseError, isPBOAuthResponseError } from "@shapediver/sdk.platform-api-sdk-v1";
```

Canonical client construction:

```ts
const client = create({
  clientId: process.env.SHAPEDIVER_CLIENT_ID!,
  clientSecret: process.env.SHAPEDIVER_CLIENT_SECRET ?? undefined,
  baseUrl: process.env.SHAPEDIVER_PLATFORM_URL ?? "https://app.shapediver.com",
});
```

Rules:

- The `v1` suffix is part of the package name: `@shapediver/sdk.platform-api-sdk-v1`.
- Prefer the latest available Platform SDK package version. Do not downgrade or omit the
  versioned package name unless the user explicitly requires an older package.
- Pass the Platform root as `baseUrl`. Do not append `/api/v1`.
- Do not invent alternate package names, manual axios wrappers, or fake SDK methods.
- Prefer SDK code for TypeScript/JavaScript unless the user explicitly asks for raw REST or
  uses a different language.

## Canonical Authentication Pattern

Authenticate before protected resource calls.

Preferred machine/server auth:

```ts
await client.authorization.passwordGrant(process.env.SHAPEDIVER_ACCESS_KEY_ID!, process.env.SHAPEDIVER_ACCESS_KEY_SECRET!);
```

Rules:

- Treat the access key ID as the SDK `username`.
- Treat the access key secret as the SDK `password`.
- Use refresh-token or authorization-code flows only when the user's application actually
  needs them.
- Keep access key secrets, client secrets, refresh tokens, bearer tokens, tickets, and GB
  JWTs server-side.
- Distinguish Platform bearer tokens from Geometry credentials. They are not
  interchangeable.

## Canonical Request And Response Pattern

SDK responses are wrapped. Read data from the correct container:

- `getResponse.data`
- `queryResponse.data.result`
- `queryResponse.data.pagination.next_offset`

Canonical query example:

```ts
const models = await client.models.query({
  filters: { "deleted_at[?]": null, "status[,]": ["done"] },
  sorters: { created_at: SdPlatformSortingOrder.Desc },
  limit: 20,
  strict_limit: true,
  offset: null,
  embed: [SdPlatformModelQueryEmbeddableFields.BackendSystem],
});
for (const model of models.data.result) console.log(model.id, model.title);
const nextOffset = models.data.pagination?.next_offset ?? null;
```

Use resource-specific embed enums when available. Treat `next_offset` as an opaque cursor.

## Canonical High-Value Resource Patterns

Model read with embeds:

```ts
const model = await client.models.get("MODEL_ID_OR_SLUG", [
  SdPlatformModelGetEmbeddableFields.BackendSystem,
  SdPlatformModelGetEmbeddableFields.Accessdomains,
  SdPlatformModelGetEmbeddableFields.BackendTicket,
]);
```

GB JWT/model token request (scopes, targets, lifetime and response fields are defined in
[references/model-tokens.md](references/model-tokens.md)):

```ts
const token = await client.modelTokens.create({
  id: "PLATFORM_MODEL_ID",
  scope: [SdPlatformModelTokenScopes.GroupView],
  lifetime: 3600,
});
// Pass token.data.access_token to the Geometry Backend client; never print or log it.
console.log(token.data.model_view_url);
```

Which ticket to use, when it becomes usable and when a JWT is needed is defined in the
Geometry Backend
[auth-and-credentials.md](../shapediver-geometry-backend/references/auth-and-credentials.md).

Domain query/create pattern:

```ts
const domains = await client.domains.query({ filters: { "name[:]": "localhost:3000" }, limit: 5 });
if (domains.data.result.length === 0) await client.domains.create({ name: "localhost:3000" });
```

Do not write code that creates API tokens; users create access keys under Settings > Developers
(details in [references/platform-backend-concepts.md](references/platform-backend-concepts.md)).

## Canonical REST Rules

Use raw REST only when requested or when working outside the supported SDK.

Base paths (OAuth, resources, webhooks) and the two required headers on protected requests are
defined in [references/auth-and-credentials.md](references/auth-and-credentials.md).

## Reference Loading

- Read [references/sdk-typescript.md](references/sdk-typescript.md) for TypeScript,
  JavaScript, Node.js, `create({ ... })`, auth flows, and wrapped response access.
- Read [references/auth-and-credentials.md](references/auth-and-credentials.md) for the
  rules on identifiers versus credentials, access keys, client IDs, base URLs, protected
  headers, and Platform-vs-Geometry credential boundaries.
- Read [references/model-tokens.md](references/model-tokens.md) for model token scopes,
  targets, lifetime and the token response.
- Read [references/pagination-and-queries.md](references/pagination-and-queries.md) for
  filters, embeds, sorting, query pagination, and query-loop patterns.
- Read [references/rest-api-patterns.md](references/rest-api-patterns.md) for cURL, raw
  REST, OAuth requests, and non-SDK language patterns.
- Read [references/credit-metrics-and-notifications.md](references/credit-metrics-and-notifications.md)
  for user and organization credit metrics (scopes, filters, row fields, failing filters) and
  notification queries.
- Read [references/platform-backend-concepts.md](references/platform-backend-concepts.md)
  for deeper control-plane concepts, model settings, sharing, and PB-vs-GB behavior.
- Read [references/openapi-on-demand.md](references/openapi-on-demand.md) only for
  endpoint/schema verification, enum confirmation, or rarely used resources.

## Safety Rules

- Credential handling follows
  [references/auth-and-credentials.md](references/auth-and-credentials.md): environment
  variables, server-side only, never printed, logged or put on a command line.
- Do not invent model IDs, slugs, domains, scopes, enum names, or token values.
- Prefer generating code or cURL for destructive PB operations instead of executing them
  automatically.
- Keep Geometry tickets and JWTs as outputs of PB workflows. Do not use them here to run
  GB sessions.
- Do not imply that `author_ticket` is the default or preferred GB credential.

## Placeholders

Use clear placeholders when values are missing:

| Value | Placeholder |
| --- | --- |
| OAuth client ID       | `SHAPEDIVER_CLIENT_ID`         |
| OAuth client secret   | `SHAPEDIVER_CLIENT_SECRET`     |
| Access key ID         | `SHAPEDIVER_ACCESS_KEY_ID`     |
| Access key secret     | `SHAPEDIVER_ACCESS_KEY_SECRET` |
| Platform root URL     | `SHAPEDIVER_PLATFORM_URL`      |
| Platform bearer token | `PLATFORM_ACCESS_TOKEN`        |
| Model ID or slug      | `MODEL_ID_OR_SLUG`             |
| Platform model ID     | `PLATFORM_MODEL_ID`            |
| Organization ID       | `ORGANIZATION_ID`              |
| User ID               | `USER_ID`                      |
| Domain name           | `DOMAIN_NAME`                  |

## Model Identifiers

The model slug, model view URL and embedding ticket are public identifiers; use the values the
user provides. Access keys and all other credentials follow
[references/auth-and-credentials.md](references/auth-and-credentials.md): code reads them from
the environment.

## Exit Criteria

- SDK examples use `@shapediver/sdk.platform-api-sdk-v1`, `create({ ... })`, and the
  correct Platform root as `baseUrl`.
- Protected SDK examples authenticate before calling protected resources.
- REST examples use the correct PB base paths and protected-header rules.
- Response access uses wrapped SDK shapes correctly, including `data.result` and
  `pagination.next_offset`.
- Token/ticket examples clearly distinguish Platform bearer tokens from GB tickets/JWTs.
- Query examples use resource-specific embeds and treat pagination defensively.
- Any request that continues into GB runtime work is routed to
  `shapediver-platform-geometry-workflows` or `shapediver-geometry-backend` as appropriate.
