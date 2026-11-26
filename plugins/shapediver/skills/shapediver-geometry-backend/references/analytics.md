# Geometry Backend Analytics: Computation Log, Session Analytics, Credit Metrics

This file is the one home for Geometry Backend analytics facts: endpoints, parameters, record
fields and their meaning, and known quirks. Code skills use it to write scripts; the act skill
`shapediver-model-insights` links here to interpret tool results. Facts marked "observed" come
from practice, not from the API specification.

Spec: Geometry Backend API v2 (`operationId`s below). Verify uncommon details with
[openapi-on-demand.md](openapi-on-demand.md).

## Access

- Every analytics call needs a Geometry Backend JWT with the `group.analytics` scope
  (permission `analytics.model.get.*`). Code gets it from the Platform: `POST /api/v1/tokens`
  (SDK `client.modelTokens.create`) with `scope: ["group.analytics"]` and either `id` (one
  model) or `ids` (several models in one authorization group). The Platform key needs the
  `tokens` scope. Which plans and scopes let an ordinary key get this token is still to verify.
- The token also returns the model's `model_view_url`; call the analytics endpoints on that
  host. Do not guess a shared host.
- `{modelId}` in the paths below is the Geometry Backend model id (`guid`), not the Platform
  model `id` and not the slug. See
  [shapediver-platform-geometry-workflows](../../shapediver-platform-geometry-workflows/SKILL.md)
  for the mapping.
- The token is a Geometry Backend credential: never send it to the Platform API, never log it.

## Timestamps

- `DateTimeMs`: 17 digits `YYYYMMDDhhmmsszzz`, UTC, for example `20261001000000000`.
- Credit metrics use `AnyDateExtended`: `YYYY`, `YYYYMM`, `YYYYMMDD` or `YYYYMMDDhh`.
- All analytics times are UTC. Day ranges are usually meant inclusive: query up to the start of
  the following day.

## Paging (both list endpoints)

- `limit` 1 to 100 (default 100), `offset` = the previous response's `pagination.next_offset`
  (an opaque continuation token). Stop when `next_offset` is missing.
- Pages can hold fewer items than `limit` even when more exist: the backend caps a page at
  roughly 1 MB of records (observed). `strict_limit=true` asks it to fill the page; whether it
  always returns full pages of 100 is still to verify. A short page is not the end of the data.
- Busy models can fail with HTTP 500 (`SdDatabaseErrorGeneric`) at 100 items per page,
  especially for session analytics (observed). Retry the same `offset` with half the `limit`.

## Computation log

`GET /api/v2/model/{modelId}/computations` (`GetModelComputations`)

| Parameter | Values | Default |
| :-- | :-- | :-- |
| `order` | `asc`, `desc` | `desc` |
| `timestamp_from`, `timestamp_to` | `DateTimeMs` | `0`, infinity |
| `status` | `success`, `timeout`, `other`, `*` | `*` |
| `type` | `computation`, `export`, `load`, `*` | `*` |
| `limit`, `strict_limit`, `offset` | see Paging | `100`, `false`, none |

Response: `computations[]`, `pagination`, `version`. Logs of busy models reach hundreds of MB
for a month; page and stream them, do not hold one huge array when you can aggregate.

### Record fields

| Field | Meaning |
| :-- | :-- |
| `id` | Geometry Backend model id |
| `compute_request_id` | Id of the processed request. **A load record has `id == compute_request_id`.** |
| `timestamp_str` (`timestamp`, deprecated integer) | Start of processing on the worker (`DateTimeMs`) |
| `timestamp_req` (epoch ms), `timestamp_req_iso` | When the request was filed |
| `timestamp_resp` | When a worker picked the request up |
| `timestamp_fin` | When processing finished |
| `exports` | Requested export ids → version hashes. Non-empty means an export. |
| `outputs` | Requested output ids → version hashes. **Hashes only, no content.** |
| `params` | Parameter values of the request |
| `status` | Result, see Status values |
| `msg` | Message from the computation process |
| `limit` | Model limits at that time: `max_comp_time` (ms), `max_output_size`, `max_export_size` (bytes) |
| `credits` | Credits charged for this request |
| `sessionId` | Session that triggered it; may be redacted or missing |
| `chargeUserId`, `chargeOrgId` | User and organization billed; may differ from the requester |
| `stats` | Timings and sizes, below |

Record types: **load** when `id == compute_request_id`; **export** when `exports` is non-empty;
otherwise a **computation**. The `type` query parameter filters the same three kinds.

### `stats` fields

All times in milliseconds, sizes in bytes.

| Field | Meaning |
| :-- | :-- |
| `time_wait` | Time the request waited before a worker started it (queueing) |
| `time_processing` | Time to process the request on the worker |
| `time_completion` | Total time to answer the request |
| `time_solver` | Grasshopper solver time |
| `time_solver_collect` | Collecting output and export data after the solve |
| `time_solver_ext` | Download and load of the model, setting parameters and solving |
| `time_storage` | Uploading result assets to storage |
| `time_cache_outputs` | Storing results in the cache |
| `time_model_download` | Downloading the model from storage; `0` if already on the worker |
| `time_model_open` | Opening (loading) the model; `0` if already loaded; excludes script compilation and the first computation |
| `time_model_prepare` | Preparing the model after loading, for example compiling scripts |
| `time_check_stored`, `time_check_loaded` | Checks before and after loading the model |
| `cpu_time_*` | CPU time for the matching `time_*` phase. `cpu_time_solver / time_solver` near 1 means the solve used a full CPU; low means waiting on I/O or CPU contention |
| `size_assets` | Uncompressed size of the resulting assets |
| `size_assets_storage` | Size of the (possibly compressed) assets uploaded to storage |
| `model.components.computed[]` | Slowest components of this computation, by processor time: `instance`, `component`, `name`, `nick_name`, `time` |
| `model.components.computing[]` | Components still running when a computation was stopped (timeouts) |
| `model.components.errors[]`, `.warnings[]` | Component errors and warnings |
| `model.count_success`, `model.count_timeout` | Successful and timed-out computations of this loaded instance of the model |
| `model.changes[]` | Parameter ids changed before this computation |

Load records carry `time_model_open`, `time_model_prepare` and `time_completion`; their solver
fields are not meaningful.

### Status values

`success`, `timeout`, `checkconfirmed`, `checkdenied`, `checkpending`,
`maxcombinedassetsizeexceeded`, `maxdbsizeperoutputexceeded`, `maxpartsperoutputexceeded`,
`maxassetpartsperoutputexceeded`, `maxtransformationsperoutputexceeded`, `maxpartsexceeded`,
`maxassetpartsexceeded`, `recoverableerror`, `unrecoverableerror`,
`nooutputdatafordefaultparametervalues`, `modelwithoutgeometryoutput`, `unknown`.
The query filter groups them as `success`, `timeout` and `other`.

### Known quirks (observed)

- **Older records while paging.** The log keeps paging past `timestamp_from` and returns
  records before the start. Always filter by timestamp yourself and report how many records
  were excluded.
- **`time_wait` holding a timestamp.** Some records have `time_wait` > 10^9: a Unix timestamp
  instead of a duration (a backend logging bug). Exclude them from wait statistics and list
  them.
- **Negative times.** Some records have negative `time_processing`, `time_completion` or
  `time_solver` (clock skew), although the spec says minimum 0. Exclude and list them.
- **Load records** have `time_wait` = -1.
- **Top 10 components only.** `computed` holds only the 10 slowest components per
  computation, so component counts and shares are lower bounds.
- **Load timing.** A load triggered together with a request is logged 0.2 to 0.4 s *before*
  the request time derived from `timestamp_str - time_wait`. When matching loads to waiting
  requests, never require "load start >= request time".
- **Retention.** About two months of history are kept (observed, not documented). Older periods
  come back empty.
- **Empty log.** An empty log does not prove a model was unused: the slug may have moved to a
  newer upload during the period ("slug swap"), and the predecessor holds the history.

## Session analytics

`GET /api/v2/model/{modelId}/sessions` (`GetModelSessionsAnalytics`)

Parameters `order`, `timestamp_from`, `timestamp_to`, `limit`, `offset` as above. The time range
filters by session **open** time.

| Field | Meaning |
| :-- | :-- |
| `id` | Session id; may be redacted |
| `status` | `open`, `pending`, `finalized` |
| `openedAt`, `closedAt` | `DateTimeMs`; `closedAt` is null while open |
| `statistics.billableCount` | Billing windows started during the session (timeslot pricing) |
| `statistics.interactionsCount` | Successful customization requests; **includes the initial default computation** |
| `statistics.exportsCount` | Successful export requests that did not also request outputs |
| `statistics.combinedCount` | Successful export requests that also requested outputs |
| `statistics.duration` | Session duration in ms |
| `chargeUserId`, `chargeOrgId` | Who is billed |
| `request.headers` | A subset of the headers sent at session open |
| `request.ip` | Anonymized client IP |

Notes:

- `statistics` is missing until the session is finalized; count those sessions separately.
- Headers seen in practice (observed): `origin`, `referer`, `user-agent`,
  `x-shapediver-origin`, `x-shapediver-useragent`, `x-shapediver-buildversion`,
  `x-shapediver-builddate`. For App Builder embeds `origin` is the App Builder host;
  `x-shapediver-origin` or `referer` names the actual site.
- Sessions without a `request` block are typically backend-ticket sessions: server-side
  clients and warm-up scripts.
- "Users never change an option" cannot be read from `interactionsCount` alone (it counts the
  initial computation); use the computation log.
- Treat `request.ip` as personal data. Code should not store or print it unless the user's
  privacy rules allow it; the plugin's own tools never return it.

## Credit metrics (Geometry Backend)

The Platform credit metrics (one row per user or organization, hour, day or month, and backend
system) are documented in
[credit-metrics-and-notifications.md](../../shapediver-platform-backend/references/credit-metrics-and-notifications.md);
use them for account totals. The Geometry Backend offers finer aggregations:

- `PUT /api/v2/analytics/credit-metrics` (`GetCreditMetrics`). Body `parameters[]`; each item has
  `id` (`{modelIds}`, `{userIds}`, `{orgIds}`, `{modelIds, userIds}` or `{modelIds, orgIds}`)
  and either `timestamp[]` or `timestamp_from` / `timestamp_to` (`AnyDateExtended`). Several
  ids or timestamps in one item are aggregated into one result; each request item yields
  exactly one response item, in order. System-wide metrics are for ShapeDiver's own systems
  only.
- `GET /api/v2/analytics/credit-metrics/timestamp/{timestamp}/user/{userId}` and
  `.../org/{orgId}`: per-model credit metrics of one user or organization for one timestamp.
  The variants without a user or organization id are for ShapeDiver's own systems only.

Response `analytics.creditMetrics[]`; each item has its id fields plus:

| Field | Meaning |
| :-- | :-- |
| `timestamp` | The period, or a "merged" specifier for aggregated requests |
| `isCompilationDone` | Aggregation for this period has finished; recent periods may still change |
| `ar.credits` | AR scene downloads charged |
| `loading.credits`, `loading.count` | Model loads: started 10-second chunks charged, and load count |
| `limited.*` | Sessions under rate-limited timeslot pricing |
| `default.*` | Sessions under default pricing |

Inside `limited` and `default`:

| Field | `limited` (timeslot) | `default` |
| :-- | :-- | :-- |
| `sessions` | `count`, `credits` (started 10-minute periods), `duration` | `count`, `duration` |
| `outputs` | `count` (pure output requests, not charged) | `credits` (pure output requests charged) |
| `exports.credits` | Pure export requests charged | Pure export requests charged |
| `combined.credits` | Output-and-export requests charged | Output-and-export requests charged |
| `computations` | `count`, `credits` (finished 10-second chunks), `duration`, `countPerChunks` | same |

Most credits of embedded models are usually `limited.sessions.credits`: every session opened by a
configurator page starts a billing window (observed).
