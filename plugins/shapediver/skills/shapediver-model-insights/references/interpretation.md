# Interpreting Computation, Load and Session Data

Read this before drawing conclusions in `shapediver-model-insights`. Field names, units and
quirks are explained in
[analytics.md](../../shapediver-geometry-backend/references/analytics.md); this file covers what
the numbers mean for the user.

## How model loading works

- **Loads are triggered by session opens, not by computation requests.** When a session opens
  for a model, the backend checks on how many workers the model is loaded and, depending on
  the owner's plan and computation priority, loads it on a number of workers.
- A configurator page usually shows a default configuration that **comes from the cache**. So
  a load often has no computation after it, and nobody waits for it.
- A user waits for a load only when a computation is requested (new parameter values, a
  non-cached initial state from a link or saved state, an export) while no worker has the
  model loaded yet:
  - request right at session open: the load starts about 0.3 s *before* the derived request
    time, and the wait is about the load duration;
  - parameter change while a load is already running: the load started seconds before the
    request.
- **Consequences:**
  - The load count is roughly the number of session opens that found the model not
    (sufficiently) loaded. It is not a session count: sessions that find the model loaded
    leave no load record, so loads are a lower bound for sessions.
  - Many loads of a rarely computed model mean **sessions are opened that are not needed**.
  - Slow loads hurt users only when a computation waits for them: count the loads followed
    by a waiting computation.
  - Mitigations for load waits: faster loads (fewer and lighter plugins, smaller referenced
    files, less script compilation), a higher computation priority (more workers keep the
    model loaded), and warm-up session opens. Measure before and after.
- **The first computation after a load runs cold** (first downloads of referenced files,
  initialisation). Its solver time is often several times the usual, and its CPU-to-wall ratio
  is low. Compare it with all other computations before judging the model's speed.

## Waits: a load or a free worker?

`time_wait` is the time before a worker started the request. Long waits with short processing
mean the request waited either for the model to be loaded or for a free worker. Tell them
apart **before** naming any other cause:

- `get_computation_stats` reports which waits end right after a load of the same model
  finished (within about 3 s). Those users waited for that load.
- Split them by when the load started relative to the request:
  - about -0.5 to 0 s: the request came at session open and the load started at once
    (wait = load time);
  - clearly negative: the user changed a parameter while a load was running;
  - clearly positive: the system held the request before starting a load. This is unusual;
    recommend asking ShapeDiver support about those windows.
- Waits *not* explained by loads point to busy workers. If the user's related models rarely
  run more jobs in parallel than their plan's workers, the cause is outside these models
  (other models of the account, uploads, development work): say so and recommend asking
  ShapeDiver support to check worker usage for the specific windows.
- Look at the time-of-day and weekday pattern of waits against traffic (counts per hour, UTC),
  and at the longest waits.

## What to look at

| Metric | How to read it |
| :-- | :-- |
| Computations vs loads vs sessions | Many loads, few computations: sessions open and results come from the cache (only new parameter combinations compute). For a helper model that should run on demand, many loads mean its sessions open too early. |
| Solver time and slowest components | One component with a large share of solver time (scripts, file imports, heavy meshing) is the first optimisation target. Shares are lower bounds (top 10 per computation only). |
| `time_wait` | Queueing; see above. Report the share of computations waiting more than 5 s and 20 s, and the minutes lost. |
| Processing vs completion | Completion includes waiting and storage; a big gap after processing points to storage or output size. |
| CPU-to-wall ratio of the solver (deep dive) | Near 1: computing on a full CPU. Low right after a load: the cold first computation. Low for computations that do *not* follow a load: other load on the same machines. File-heavy models are low in general; compare within one model only. |
| Output and export sizes | Close to the model's limits (`get_model`): risk of size-exceeded failures; large outputs also slow down storage and the viewer. |
| Failures | Group by status: timeouts against `max_comp_time`, size limits, check results, errors. Quote the messages; match them with notifications. |
| Sessions | Counts per day, billable windows, interactions (includes the initial default computation), durations, origins and referrers: which sites open the model. Sessions without request headers are usually server-side clients or warm-up scripts. |
| Credits | Use the row totals. Most credits of embedded models are usually session billing windows, so credits follow session opens more than computations. A spike with flat computations points to more session opens (new site, crawler, warm-up script). |

## Pitfalls observed in practice

- Matching loads to waits with "load start >= request time" misses almost every match,
  because loads are logged 0.2 to 0.4 s before the derived request time. This once led to the
  wrong conclusion that waits came from other load on the system.
- The log returns records older than the start of the period while paging; the tool filters
  them and lists them. Do not count them.
- `time_wait` sometimes holds a Unix timestamp, and some records have negative times; they are
  excluded and listed, mention them in the data-quality section.
- A model's log can be empty although the slug was live: the model behind the slug was
  replaced, and the old one may be deleted.
- Percentiles of fewer than about 20 values are not meaningful.
- "Never changes an option" cannot be read from session interaction counts; use the
  computation log.
