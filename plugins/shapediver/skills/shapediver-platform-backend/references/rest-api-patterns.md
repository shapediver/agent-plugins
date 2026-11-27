# ShapeDiver Platform Backend REST And cURL Patterns

Read this reference when the user explicitly wants raw REST, cURL, non-SDK language code,
or HTTP-level explanation.

## Base URL Rules

Use the Platform root exactly once and build the correct surface from it:

- OAuth: `{platformRoot}/oauth/...`
- Platform resources: `{platformRoot}/api/v1/...`
- Webhooks: `{platformRoot}/webhook/v1/...`

Do not send `/api/v1` as the Platform root itself.

## Keep Credentials Out Of Command Lines And Output

Shell expansion happens before `curl` starts, so `-H "Authorization: Bearer ${TOKEN}"` or
`--data-urlencode "password=${SECRET}"` puts the secret into the process list, where other
users and tools can read it. Every example below therefore:

- passes secrets to `curl --config -` on standard input, written by the shell builtin
  `printf`, so they never become process arguments and never touch a temporary file;
- keeps tokens in unexported shell variables, never in a file, a URL or `set -x` output;
- filters responses through `jq` so credential fields are never printed.

Prefer a short script in the user's language that reads the environment variables itself
when the user does not specifically want cURL. The access key and the client secret come
from the environment (`SHAPEDIVER_ACCESS_KEY_ID`, `SHAPEDIVER_ACCESS_KEY_SECRET`,
`SHAPEDIVER_CLIENT_ID`, `SHAPEDIVER_CLIENT_SECRET`); never ask the user to paste them.

Define these once per shell session:

```bash
SD_PLATFORM="${SHAPEDIVER_PLATFORM_URL:-https://app.shapediver.com}"

# Removes credential fields from any JSON response before it is printed.
SD_REDACT='walk(if type == "object" then del(.access_token, .refresh_token, .backend_ticket, .author_ticket, .key_secret) else . end)'

# Calls a protected Platform endpoint. The bearer token reaches curl on standard input.
sd_platform() {
  printf 'header = "Authorization: Bearer %s"\n' "$PLATFORM_ACCESS_TOKEN" |
    curl --silent --show-error --fail --config - \
      -H "X-ShapeDiver-Client: ${SHAPEDIVER_CLIENT_ID}" "$@"
}
```

The `printf` format assumes the values contain no `"` or `\`, which holds for ShapeDiver
keys and tokens.

## OAuth Password Grant With Access Keys

Preferred machine flow. The token goes straight into a shell variable:

```bash
PLATFORM_ACCESS_TOKEN="$(
  printf 'data-urlencode = "%s"\n' \
    "grant_type=password" \
    "username=${SHAPEDIVER_ACCESS_KEY_ID}" \
    "password=${SHAPEDIVER_ACCESS_KEY_SECRET}" \
    "client_id=${SHAPEDIVER_CLIENT_ID}" \
    "client_secret=${SHAPEDIVER_CLIENT_SECRET}" |
  curl --silent --show-error --fail --config - \
    -H "Content-Type: application/x-www-form-urlencoded" \
    "${SD_PLATFORM}/oauth/token" |
  jq -r '.access_token'
)"
```

`access_token` is the Platform bearer token for later Platform requests. Never echo it.

## Refresh Token Flow

```bash
SD_RESPONSE="$(
  printf 'data-urlencode = "%s"\n' \
    "grant_type=refresh_token" \
    "refresh_token=${PLATFORM_REFRESH_TOKEN}" \
    "client_id=${SHAPEDIVER_CLIENT_ID}" \
    "client_secret=${SHAPEDIVER_CLIENT_SECRET}" |
  curl --silent --show-error --fail --config - \
    -H "Content-Type: application/x-www-form-urlencoded" \
    "${SD_PLATFORM}/oauth/token"
)"
PLATFORM_ACCESS_TOKEN="$(printf '%s' "$SD_RESPONSE" | jq -r '.access_token')"
PLATFORM_REFRESH_TOKEN="$(printf '%s' "$SD_RESPONSE" | jq -r '.refresh_token')"
unset SD_RESPONSE
```

## Protected Request Header Pattern

Most protected Platform requests need both headers; `sd_platform` sends them:

```text
Authorization: Bearer PLATFORM_ACCESS_TOKEN
X-ShapeDiver-Client: SHAPEDIVER_CLIENT_ID
```

## Query Models

Many list endpoints use `POST .../query`.

```bash
sd_platform -X POST "${SD_PLATFORM}/api/v1/models/query" \
  -H "Content-Type: application/json" \
  -d '{
    "filters": {
      "deleted_at[?]": null,
      "status[,]": ["done"]
    },
    "sorters": {
      "created_at": "desc"
    },
    "embed": ["backend_system", "tags"],
    "limit": 20,
    "strict_limit": true,
    "offset": null
  }' |
  jq \"$SD_REDACT\"
```

When paginating:

- read `data.pagination.next_offset`,
- pass it back unchanged as the next `offset`.

## Get A Model With Embeds

```bash
sd_platform -G "${SD_PLATFORM}/api/v1/models/${MODEL_ID_OR_SLUG}" \
  --data-urlencode "embed[]=backend_system" \
  --data-urlencode "embed[]=accessdomains" \
  --data-urlencode "embed[]=ticket" \
  --data-urlencode "embed[]=backend_ticket" |
  jq "$SD_REDACT"
```

Useful embeds depend on the task:

- `backend_system`
- `accessdomains`
- `global_accessdomains`
- `ticket`
- `backend_ticket`
- token-related embeds when the workflow requires them

Keep distinctions explicit:

- Platform bearer token authorizes the request above.
- `ticket` in the response is the embedding ticket, a public identifier for browser code.
- `backend_ticket` is a Geometry Backend credential, not a Platform bearer token. `jq
  "$SD_REDACT"` removes it from the printed output; code that needs it reads it from the
  response into a variable and never prints it.

## Domain Query And Create

```bash
sd_platform -X POST "${SD_PLATFORM}/api/v1/domains/query" \
  -H "Content-Type: application/json" \
  -d '{
    "filters": {
      "name[:]": "DOMAIN_NAME"
    },
    "limit": 10
  }' |
  jq \"$SD_REDACT\"
```

```bash
sd_platform -X POST "${SD_PLATFORM}/api/v1/domains" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "DOMAIN_NAME"
  }' |
  jq \"$SD_REDACT\"
```

Remember:

- hostnames are exact,
- include non-standard ports,
- subdomains are not implied.

## API Tokens

API token scopes are hyphenated strings such as `"models-read"`, `"models-write"` and `"models-full"`; in the TypeScript SDK they are enum members such as `SdPlatformApiTokenScopes.ModelsWrite`.

Users create access keys themselves under Settings > Developers on shapediver.com, where the
secret is shown to them once and goes straight into their secret store or environment. Do not
generate code that creates API tokens: the `key_secret` in its response would pass through a
terminal, a log or the chat. Listing existing tokens is fine; `jq "$SD_REDACT"` keeps any
secret field out of the output.

## Geometry Backend Token Or JWT Request

Use the Platform Backend to request Geometry Backend authorization tokens when strong
authorization or scoped backend access is needed.

Model token scopes are strings in REST bodies (`"group.view"`, `"group.export"`, `"group.owner"`, `"group.analytics"`) and enum members in the TypeScript SDK (`SdPlatformModelTokenScopes.GroupView`, `...GroupExport`, `...GroupOwner`, `...GroupAnalytics`).

```bash
SD_RESPONSE="$(sd_platform -X POST "${SD_PLATFORM}/api/v1/tokens" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "PLATFORM_MODEL_ID",
    "scope": ["group.view"],
    "lifetime": 3600
  }')"
GB_JWT="$(printf '%s' "$SD_RESPONSE" | jq -r '.access_token')"
printf '%s' "$SD_RESPONSE" | jq "$SD_REDACT"   # prints model_view_url, never the token
unset SD_RESPONSE
```

Expected response data can include:

- `access_token`
- `model_view_url`
- model or backend identifiers

This token is for Geometry Backend or Viewer-side authorization, not for Platform API
calls.
Use a real Platform model ID here, not a slug guess.

## Saved State Query And Create

```bash
sd_platform -X POST "${SD_PLATFORM}/api/v1/saved_states/query" \
  -H "Content-Type: application/json" \
  -d '{
    "filters": {
      "model_id[:]": "PLATFORM_MODEL_ID"
    },
    "limit": 20
  }' |
  jq \"$SD_REDACT\"
```

```bash
sd_platform -X POST "${SD_PLATFORM}/api/v1/saved_states" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Preset A",
    "model_id": "PLATFORM_MODEL_ID",
    "parameters": {
      "Width": "1200"
    },
    "visibility": "private"
  }' |
  jq \"$SD_REDACT\"
```

## Webhook Boundary

Platform webhooks live under `{platformRoot}/webhook/v1/...`.

Only generate webhook examples when the user explicitly asks for them. If payload shape or
signature requirements are uncertain, verify them in the OpenAPI docs instead of guessing.

## Error Handling

Inspect both HTTP status and response JSON. Common categories:

- auth failure: missing/expired bearer token, bad OAuth request, or missing
  `X-ShapeDiver-Client`
- permission failure: valid auth but insufficient access
- validation failure: invalid fields, enum values, filter structure, or missing required
  properties
- missing resource: wrong slug, ID, or inaccessible object
- deployment mismatch: wrong Platform root for an enterprise/dedicated tenant

If endpoint fields, enum names, or patch/create payloads are uncertain, stop and verify
through [openapi-on-demand.md](openapi-on-demand.md) instead of inventing them.
