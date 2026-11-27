# Geometry Backend Auth And Credentials

Read this reference when the main problem is choosing the correct GB credential and host.

## Canonical Runtime Inputs

For backend/runtime SDK code, gather:

- `modelViewUrl`
- backend ticket (credential, from the environment) or embedding ticket (public identifier)
- JWT/model token (credential, from the environment or issued at runtime) when strong authorization is enabled or when the workflow already uses a
  PB-issued GB token
- current parameter/output/export metadata or explicit placeholders

If these values still need to be resolved from a slug/id/guid or PB credentials, load
`shapediver-platform-geometry-workflows` first.

## Ticket Choice

- Embedding ticket: browser embedding, Viewer, or direct embedding flows.
- Backend ticket: server scripts, CLI tools, automation, exports, file uploads, and other
  headless runtime flows.
- Author ticket: elevated authoring-style access only when the workflow explicitly requires
  it.

Do not use embedding tickets for server-side runtime examples by default.

## JWT / Model Token Rules

Use a JWT/model token when:

- the model requires strong authorization,
- the workflow came from PB token issuance,
- the workflow needs explicit scopes such as export, owner, or analytics access.

TypeScript configuration pattern:

```ts
const config = new Configuration({
  basePath: modelViewUrl,
  accessToken: jwt,
});
```

Rules:

- JWTs and tickets are different artifacts.
- PB bearer tokens are different again; they do not belong in GB runtime calls.
- Keep backend tickets and JWTs server-side; never print or log them.

## `modelViewUrl` Rule

Always use the real backend host for the model:

- from PB `model_view_url`, or
- from PB `backend_system.model_view_url`, or
- from trusted user-provided model metadata.

Do not hardcode a shared host when the real host is already known.

## Identifiers And Credentials

- Public identifiers: model slug, `modelViewUrl`, embedding ticket. Use them as given.
- Credentials: backend ticket, author ticket, JWT/model token, Platform bearer token, access
  key. Never ask for them in chat, never accept or repeat a pasted one, never print or log
  them, and never put them on a command line, in a URL or in a file.

Generated code reads credentials from the environment or obtains them at runtime:

```ts
const backendTicket = process.env.SHAPEDIVER_BACKEND_TICKET; // set by the user, never pasted into chat
const jwt = process.env.SHAPEDIVER_JWT; // optional; or issue one through the Platform Backend
```

## Placeholder Set

Use for public identifiers and ids:

- `PASTE_YOUR_MODEL_VIEW_URL_HERE`
- `PARAMETER_ID`
- `OUTPUT_ID`
- `EXPORT_ID`

Credentials get no placeholder in code: name the environment variable instead. Do not invent
real values.
