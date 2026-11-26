# Related Models and Instancing

For `shapediver-model-insights` when the user says models are used together. Without a
relationship, skip this and analyse each model on its own (still compare models that share a
backend system).

## What instancing is

One **controller** model computes which other models (**instances**) are needed, and the
client (for example the ShapeDiver App Builder) opens sessions for them.

## What to check

- **Sequential chain on page load.** Controller session → controller output parsed → Platform
  lookup of each instance model (including a CORS preflight) → instance sessions → instance
  computations. Each step waits for the previous one; instance sessions cannot start before
  the controller output is known unless they are declared up front. Estimate the chain from
  the typical load, wait and processing times of each step.
- **Synchronisation points.** Clients may wait for all instance lookups or sessions before
  continuing. Only the final "show the results together" step needs to wait; earlier waits
  add the slowest model's latency to every model.
- **Worker pressure.** The controller and N instance models compete for the plan's workers.
  Check whether waits coincide with many parallel instance requests (counts per hour; the
  exact concurrency needs the raw log of all models, a deep dive).
- **Loading and eviction.** Session opens trigger loads, workers keep a limited set of models
  loaded, and a request for a model not loaded on a free worker waits for a load. Many
  instance models, or helper models whose sessions are opened eagerly, make evictions more
  likely. Look at the load count of each instance against its computation count.
- **Coverage per model.** Slug swaps happen per model: check every instance for predecessors.

## Typical recommendations

| Recommendation | Owner |
| :-- | :-- |
| Open helper or instance sessions only when they are needed | App developer |
| Declare instance models up front so their sessions open in parallel with the controller | App developer |
| Remove early synchronisation points; wait only before showing results together | App developer |
| Keep models warm: a higher computation priority or scheduled warm-up session opens; measure before and after | Model owner, with ShapeDiver support |
| Make instance models lighter to load (plugins, referenced files, scripts) | Model author |
