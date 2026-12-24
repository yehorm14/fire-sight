# ADR-008: Prometheus metrics on the API, off in production by default

- **Status:** proposed
- **Date:** 2026-12-24
- **Advisor review:** not reviewed yet

## Context
The API logs problems but keeps no numbers: nobody can say how many requests it answers, how fast, or how often it fails. The owner also wants the project to show standard monitoring tools. The API is public and has no login (ADR-001), runs as one process on Render's free plan (ADR-004), and keeps its runtime dependencies few.

## Decision
The API counts and times requests with `prometheus-client` and serves the result at `/metrics`. The route is on in local development and off in production unless `FIRE_SIGHT_ENABLE_METRICS=1`. Prometheus and Grafana run locally from `monitoring/compose.yaml`; nothing new is hosted.

Labels hold only a closed set of values: route templates rather than addresses, known HTTP methods, status codes. No client address, ID or query string is recorded.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| `prometheus-client` and a small middleware (chosen) | One dependency with none of its own; the labels are ours to control | About 100 lines to maintain |
| A ready-made FastAPI instrumentation package | Less code | Another dependency that must keep pace with FastAPI; the model and explanation metrics still need our code |
| OpenTelemetry SDK | Also covers traces; vendor neutral | More packages and a collector to run, for one service |
| Always serve `/metrics` | Could be scraped in production at once | Anyone could read traffic and error figures |

## Consequences
Easier: seeing the effect of a change on speed and errors; adding alerts later. Harder: one more runtime package to audit and update. Counts live in one process and return to zero on restart, which Prometheus handles, but more than one worker would need the client's multiprocess mode. Watching the live service would need a login on `/metrics` and somewhere to run Prometheus. A free Render service also sleeps when idle, and regular scraping would keep it awake and use up its monthly hours.

## Advisor notes
None yet.
