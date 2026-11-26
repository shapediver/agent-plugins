# Report Structure and Writing Rules

For Step 5 of `shapediver-model-insights`. Save the report as
`<project>_model-stats_<from>_<to>.md` where the user chose, or give it in the conversation
when the client cannot write files.

## Structure

```markdown
# Model statistics: <project or model names>
Period: <from> – <to> (UTC) · Generated: <date> · Models: <n>

## Summary
3–6 bullets: the most important findings, each with its number, and the top 2–3
recommendations.

## Scope and data quality
Table: model | slug | role (independent, controller, instance, predecessor) | coverage (first–last
record) | computations | exports | loads | sessions | excluded records (why)
Notes: slug swaps and predecessors, missing days, small samples.

## Per model
### <title> (`<slug>`)
2–4 bullets of findings: loads vs computations vs sessions, slowest components with their
share, waits and how many were explained by loads, failures.
Statistics table (n, min, avg, max, p50, p90, p95, p99) for: solver, solver collect, storage,
processing, wait, completion, asset size, model open, model prepare.

## How the models interact            (only if models are used together)
Waits by UTC hour against traffic, load-explained waits (split by when the load started),
eager session opens of helper or instance models, the instancing chain, concurrency (deep dive
only).

## Usage and credits                   (when asked or relevant)
Sessions per day, origins and referrers, credits per day or month and per model, credit-limit
notifications.

## Conclusions
Numbered, each tied to evidence. Separate measured facts from inferences ("points to",
"likely").

## Recommendations
Table: recommendation | owner (model author / app developer / ShapeDiver support) | expected
effect | effort.

## Method
Tools and period, filters (type, status), records excluded and why, limitations: only the 10
slowest components per computation are logged, the log keeps about two months, percentiles
from fewer than about 20 values are not meaningful.
```

Typical recommendations: optimise the dominant component; reduce output size; precompute or
cache common states; avoid unnecessary synchronisation points; declare instance sessions early;
keep models warm; ask ShapeDiver support to check worker usage for specific windows; report
logging anomalies found.

## Writing rules

- Lead with the answer. Short sentences.
- Every number has its unit (ms or s, MB, credits, per day). Use tables for numbers.
- Explain each technical term once: wait = time before a worker starts the request; completion
  = total time to answer; load = opening the model on a worker.
- Never present an inference as a measured fact; say what would confirm it.
- Name the data source of each claim (computation log, session analytics, credit metrics,
  notifications).
- Include only the user's own models and account. No IP addresses or personal data of end
  users.
