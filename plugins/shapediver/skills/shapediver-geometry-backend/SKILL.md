---
name: shapediver-geometry-backend
description: >
  Use this skill when the user wants code they run themselves with a ShapeDiver
  Geometry Backend SDK: TypeScript or JavaScript
  (`@shapediver/sdk.geometry-api-sdk-v2`), Python (`geometry-api-v2`) or PHP.
  Covers sessions, parameters, outputs, exports, file parameters, sdTF, asset
  downloads, error handling, scripts that read the computation log or session
  analytics, and Geometry Backend architecture, once `modelViewUrl` and a
  backend ticket or JWT are known to the code. Do NOT use this skill for
  Platform resources such as models, domains, saved states or API tokens; use
  `shapediver-platform-backend`. Do NOT use it for browser viewers; use
  `shapediver-viewer`. If the code must first resolve a slug or access keys on
  the Platform, use `shapediver-platform-geometry-workflows`. Do NOT use it when
  the user wants the assistant to inspect, compute or export their models now;
  use `shapediver-models`. Do NOT use it when the user wants the assistant to
  analyse performance or failures now; use `shapediver-model-insights`.
license: MIT
---

# ShapeDiver Geometry Backend SDKs

> **Before you start:** This skill is for code or configuration the user runs themselves.
> If the user wants you to do something in their ShapeDiver account now (list, inspect,
> compute, export, upload or publish their models), use `shapediver-router` instead and
> write no code unless they ask for it. If it is unclear which skill fits, read
> `shapediver-router` first. Never ask the user to paste a
> key, secret or token into the chat.

This is the SDK implementation skill for Geometry Backend runtime code. Use it to generate
working code for sessions, outputs, exports, file parameters, downloads, and GB-side
troubleshooting.

If the user has only a slug or Platform access keys, say first, in one sentence, that
Geometry Backend code needs the model view URL and a backend ticket or JWT, which the Platform
provides; then use `shapediver-platform-geometry-workflows`.

## Scope And Non-Goals

Use this skill when the task is GB runtime code and the main job is to write correct SDK
usage.

Use a neighboring skill instead when:

- PB must still resolve `modelViewUrl`, ticket, or JWT:
  `shapediver-platform-geometry-workflows`
- the task is PB-only resource management:
  `shapediver-platform-backend`
- the task is Viewer/App Builder browser work:
  `shapediver-viewer` or `shapediver-appbuilder*`

Do not turn this skill into:

- Viewer browser code,
- PB control-plane code,
- App Builder guidance,
- Grasshopper authoring advice.

## Canonical Packages And Imports

Choose one SDK based on the user's runtime and stay inside that SDK's idioms.

| Language/runtime | Package | Install | Load next |
| --- | --- | --- | --- |
| TypeScript / JavaScript / Node.js | `@shapediver/sdk.geometry-api-sdk-v2` | `npm i @shapediver/sdk.geometry-api-sdk-v2` | [references/sdk-typescript.md](references/sdk-typescript.md) |
| Python | `geometry-api-v2` | `pip install geometry-api-v2` | [references/sdk-python.md](references/sdk-python.md) |
| PHP | `shapediver/geometry-api-v2` | `composer require shapediver/geometry-api-v2` | [references/sdk-php.md](references/sdk-php.md) |

Canonical TypeScript imports:

```ts
import { Configuration, SessionApi, OutputApi, ExportApi, FileApi, UtilsApi, processError, ResponseError, type ReqCustomization, type ReqExport } from "@shapediver/sdk.geometry-api-sdk-v2";
```

Rules:

- The `v2` suffix is part of the package name: `@shapediver/sdk.geometry-api-sdk-v2`.
- Prefer the latest available Geometry SDK package version. Do not downgrade or omit the
  versioned package name unless the user explicitly requires an older package.
- Do not invent alternate package names or import paths.
- Do not drop to raw REST when the SDK already covers the operation.
- Do not mix TypeScript, Python, and PHP patterns in one answer.

## Canonical Configuration And Authentication

```ts
const config = new Configuration({
  basePath: modelViewUrl, // the model's real host, never a guessed default
  accessToken: jwt, // optional unless strong authorization is enabled
});
```

Ticket kinds and lifecycle, when a JWT is needed, how to choose `modelViewUrl`, and the
operations restricted to ShapeDiver's own systems are defined in
[references/auth-and-credentials.md](references/auth-and-credentials.md). Handling of
credentials (environment variables, server-side only, never printed) is defined in the Platform
Backend [auth-and-credentials.md](../shapediver-platform-backend/references/auth-and-credentials.md).

If `modelViewUrl`, backend ticket/JWT, or current metadata still need to be resolved from
Platform inputs, stop and load `shapediver-platform-geometry-workflows` first.

## Canonical Session Lifecycle

Create one session, reuse it for related work, then close it in `finally`.

```ts
const sessionApi = new SessionApi(config);
const session = await sessionApi.createSessionByTicket(backendTicket);
try {
  console.log(session.sessionId, session.parameters ?? {}, session.outputs ?? {}, session.exports ?? {});
} finally {
  await sessionApi.closeSession(session.sessionId);
}
```

Use `createSessionByModel(guid)` only when the user actually has a JWT-based model flow
that supports it. Do not substitute slug or PB model `id` there.

## Canonical Request And Response Patterns

Generated SDK calls (SDK 4.x) resolve to the response DTO itself; there is no `.data`.
Treat nested sections as optional.

Outputs:

```ts
const params: ReqCustomization = { [parameterId]: parameterValue };
const outputResult = await new OutputApi(config).computeOutputs(session.sessionId, params);
const output = outputResult.outputs?.[outputId];
```

Exports:

```ts
const exportReq: ReqExport = {
  parameters: { [parameterId]: parameterValue },
  exports: [exportId],
  max_wait_time: 120_000,
};
const exportResult = await new ExportApi(config).computeExports(session.sessionId, exportReq);
```

Use `UtilsApi.submitAndWaitForOutput(...)` or `UtilsApi.submitAndWaitForExport(...)` when
the answer should wait for delayed results instead of returning raw polling state.

File parameters:

```ts
const upload = await new FileApi(config).uploadFile(session.sessionId, {
  [fileParameterId]: { filename, format: mimeType, size: byteLength },
});
const uploaded = upload.asset.file[fileParameterId];
await new UtilsApi(config).uploadAsset(uploaded.href, fileBytes, uploaded.headers);
const fileParams: ReqCustomization = { [fileParameterId]: uploaded.id };
```

Downloads:

- Use output/export `content` from the SDK response.
- Use SDK download helpers such as `UtilsApi.downloadAsset(...)` when a full asset URL is
  present; it returns a fetch `Response` (see
  [references/uploads-and-downloads.md](references/uploads-and-downloads.md)).
- Do not invent permanent asset URLs.
- Missing `outputs`, `exports`, `content`, or upload asset blocks usually means metadata,
  session-state, or permission issues; do not assume they always exist.

## Canonical Error Handling

```ts
try {
  // SDK calls
} catch (err) {
  const shapediverError = await Promise.resolve(processError(err as Error));
  if (shapediverError instanceof ResponseError) {
    console.error(shapediverError.status, shapediverError.type, shapediverError.message, shapediverError.description);
  } else {
    console.error(shapediverError);
  }
}
```

Surface ShapeDiver-specific failure details. Do not replace them with a generic
`"request failed"` message.

## High-Frequency Anti-Patterns

- Do not hardcode a shared GB host, and do not use embedding tickets for backend automation
  ([references/auth-and-credentials.md](references/auth-and-credentials.md)).
- Do not send Platform bearer tokens to GB endpoints.
- Do not offer operations restricted to ShapeDiver's own systems (listing models or model
  states, system credit metrics, creating tickets); no token or scope unlocks them. When asked,
  say so. For model states: getting, creating and applying a state by id work; listing them
  does not. Model states are Geometry Backend objects, not the Platform's saved states.
- Do not write `.data` after a Geometry SDK call.
- Do not assume `outputs`, `exports`, `content`, or upload asset sections always exist.
- Do not open one GB session per tiny operation.
- Do not forget `closeSession(...)` in `finally`.
- Do not use `{ id: exportId }`; current export requests use `exports: [exportId]`.
- Do not attach GB bearer auth to the presigned upload URL.
- Do not invent parameter, output, export, session, ticket, JWT, host, or asset values.

## Reference Loading Map

- Read [references/sdk-typescript.md](references/sdk-typescript.md) for Node.js,
  TypeScript, JavaScript, `Configuration`, direct DTO responses, and polling helpers.
- Read [references/sdk-python.md](references/sdk-python.md) for Python syntax.
- Read [references/sdk-php.md](references/sdk-php.md) for PHP syntax and Composer setup.
- Read [references/auth-and-credentials.md](references/auth-and-credentials.md) when the
  main problem is ticket vs JWT vs `modelViewUrl`, or an operation might be restricted to
  ShapeDiver's own systems.
- Read [references/uploads-and-downloads.md](references/uploads-and-downloads.md) for file
  parameters, presigned uploads, output/export downloads, and session-bound asset handling.
- Read [references/error-handling.md](references/error-handling.md) for response-error
  handling, session expiry, and permission-gated fields.
- Read [references/analytics.md](references/analytics.md) for the computation log, session
  analytics and Geometry Backend credit metrics: endpoints, parameters, record fields, the
  `group.analytics` token, paging and known quirks.
- Read [references/geometry-backend-concepts.md](references/geometry-backend-concepts.md)
  only for deeper architecture or lifecycle questions.
- Read [references/openapi-on-demand.md](references/openapi-on-demand.md) only when the
  SDK reference is still insufficient or the user explicitly asks for endpoint/schema
  verification.

## Placeholders

Use explicit placeholders when the user has not supplied concrete values. Credentials are never
placeholders in code; the code reads them from the environment:

| Value | In generated code |
| --- | --- |
| Backend ticket | `process.env.SHAPEDIVER_BACKEND_TICKET` (credential) |
| JWT | `process.env.SHAPEDIVER_JWT`, or issued at runtime (credential) |
| Model view URL | `PASTE_YOUR_MODEL_VIEW_URL_HERE` |
| Parameter id | `PARAMETER_ID` |
| Output id | `OUTPUT_ID` |
| Export id | `EXPORT_ID` |
| File parameter id | `FILE_PARAMETER_ID` |

The model slug, the model view URL and the embedding ticket are public identifiers: use them
as the user or `shapediver-router` gives them. Backend tickets, author tickets and JWTs are
credentials; the rules for them (environment lookup in TypeScript, Python and PHP, what to do
when a user pastes one, never print or log) are defined once in the Platform Backend
[auth-and-credentials.md](../shapediver-platform-backend/references/auth-and-credentials.md).

## Exit Criteria

- The answer uses the correct SDK package and import style for the user's language.
- The SDK is configured with the real `modelViewUrl`, not a guessed default host.
- The answer uses the correct runtime credential: backend ticket for backend work, JWT when
  required, and never a PB bearer token as a GB credential.
- The code reads DTOs directly from SDK responses (no `.data` in SDK 4.x) and checks
  permission-gated sections defensively.
- Related GB work reuses one session and closes it explicitly in the cleanup path.
- Output/export/file-upload request shapes match the current SDK patterns.
- Downloads and uploads use the SDK-returned asset data instead of invented URLs.
- Any missing PB prerequisites are called out and routed to
  `shapediver-platform-geometry-workflows`.
