# Platform Backend Auth And Credentials

Read this reference when the main problem is PB authentication, base URLs, client IDs,
credential handling or credential boundaries. It is the one place that defines which values are
public identifiers and which are credentials; the Geometry Backend and workflow skills link here.

## Identifiers And Credentials

Public identifiers (use them as the user gives them; code may hardcode them):

- model slug, Platform model `id`, GB `guid`,
- `modelViewUrl` / `model_view_url`,
- embedding ticket (`ticket`): it ships in browser code by design,
- domain names, organisation and user ids, the OAuth client ID.

Credentials:

- access key ID and secret, OAuth client secret, refresh tokens, Platform bearer tokens,
- backend tickets, author tickets, and Geometry Backend JWTs/model tokens,
- the secret of a webhook identifier.

Rules for credentials:

- Never ask for one in the chat. Never accept or repeat one a user pastes: say it is now exposed
  in the transcript (an access key should be revoked under Settings > Developers and replaced),
  then continue with code that reads it from the environment.
- Never print or log one, and never put one on a command line, in a URL or in a file.
- Generated code reads credentials from the environment or obtains them at runtime. Names used
  in this plugin: `SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET`,
  `SHAPEDIVER_CLIENT_ID`, `SHAPEDIVER_CLIENT_SECRET`, `SHAPEDIVER_BACKEND_TICKET`,
  `SHAPEDIVER_JWT`. `SHAPEDIVER_PLATFORM_URL` is the Platform root (not a credential). Use the
  equivalent environment lookup in Python and PHP.
- Keep credentials server-side. Only the embedding ticket belongs in browser code.
- Users create access keys themselves under Settings > Developers; the secret goes straight into
  their secret store or environment. See "API clients and access keys" in
  [platform-backend-concepts.md](platform-backend-concepts.md).
- cURL needs extra care to keep credentials off the process list: see
  [rest-api-patterns.md](rest-api-patterns.md).

## SDK Client Setup And Machine Auth

`create({ ... })` with the Platform root as `baseUrl` (never `/api/v1`), then
`client.authorization.passwordGrant(...)` with the access key ID as username and the access key
secret as password. Code: [sdk-typescript.md](sdk-typescript.md). Prefer this for server
automation unless the user explicitly needs another OAuth flow.

## Protected REST Headers

Most protected PB REST calls need both:

- `Authorization: Bearer <platform-access-token>`
- `X-ShapeDiver-Client: <client-id>`

Base paths:

- OAuth: `{platformRoot}/oauth/...`
- Platform resources: `{platformRoot}/api/v1/...`
- Webhooks: `{platformRoot}/webhook/v1/...`

## Credential Boundaries

Keep these distinct:

- Platform bearer token: PB API calls only,
- Geometry Backend ticket: GB session creation,
- Geometry Backend JWT/model token: GB strong authorization, issued by the Platform; see
  [model-tokens.md](model-tokens.md).

Do not send PB bearer tokens to GB endpoints and do not use GB tickets as PB auth. Which ticket
to use when is defined in the Geometry Backend
[auth-and-credentials.md](../../shapediver-geometry-backend/references/auth-and-credentials.md).
