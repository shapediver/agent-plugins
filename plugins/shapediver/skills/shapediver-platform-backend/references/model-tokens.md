# Model Tokens And Scopes

Read this reference when code requests a Geometry Backend JWT/model token from the Platform
(`POST /api/v1/tokens`, SDK `client.modelTokens.create(...)`). It is the one place that
defines token scopes, token targets, lifetime and the token response. The SDK example is in
[sdk-typescript.md](sdk-typescript.md), the REST example in
[rest-api-patterns.md](rest-api-patterns.md); both link here instead of repeating this.

## Scopes

The request body lists scopes. REST bodies use the string, the TypeScript SDK the enum member
`SdPlatformModelTokenScopes.<Member>`. Request the smallest set that does the task.

| REST string | SDK enum member | Use for |
| --- | --- | --- |
| `group.view` | `GroupView` | Reading model metadata (parameters, outputs, exports) and computing outputs. |
| `group.export` | `GroupExport` | Computing exports. |
| `group.owner` | `GroupOwner` | Model upload and owner-level model management on the Geometry Backend. |
| `group.analytics` | `GroupAnalytics` | Runtime analytics: computation log and session analytics. |
| `file.download` | `FileDownload` | Downloading a model's Grasshopper file. Request only when the task names it. |

Typical sets: compute outputs `GroupView`; compute exports `GroupView` + `GroupExport`;
upload, check and publish a model `GroupOwner` + `GroupView` (never `GroupExport` unless the
same code also exports); analytics `GroupAnalytics`.

## Token targets

- Model token: `id` (one Platform model id, not a slug and not a GB `guid`) or `ids` (several
  models share one authorization group). All five scopes are allowed.
- User or organisation token: `user_ids` or `org_ids` plus `backend_system_alias`. Only
  `group.analytics` is allowed.

## Lifetime

`lifetime` is in seconds. The Platform documents it as applied only when it is shorter than the
client's minimum token lifetime, so use it to shorten a token, not to extend one. Tokens expire:
code that outlives one requests a fresh token.

## Response

| Field | Kind | Meaning |
| --- | --- | --- |
| `access_token` | credential | Bearer JWT for the Geometry Backend or Viewer. Never a Platform bearer token. Never print or log it. |
| `model_view_url` | public identifier | The Geometry Backend host; see "`modelViewUrl` selection" in the Geometry Backend [auth-and-credentials.md](../../shapediver-geometry-backend/references/auth-and-credentials.md). |
| `guid` / `guids` | identifier | GB model id(s) when the token was requested for one or several models. Optional in the type: check it before use. This is not the Platform model `id`. |

`model_mgmt_url` is obsolete; use `model_view_url`.

The token is not a Platform credential. Which credential goes to which API is defined in
[auth-and-credentials.md](auth-and-credentials.md).
