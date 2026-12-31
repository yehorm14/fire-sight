# ADR-014: Prometheus metrics from the API, sent out while it is awake

- **Status:** accepted (the owner chose to measure the live server on 2026-12-31)
- **Date:** 2026-12-31 (first proposed on 2026-12-24, with metrics on a developer's computer only)
- **Advisor review:** pending

## Context
The API logs problems but keeps no numbers: nobody can say how many requests it answers, how fast, or how often it fails. The owner wants to see how the live server is doing, with Prometheus and Grafana.

The API is public and has no login (ADR-001). It runs as one process on Render's free plan (ADR-004), which switches it off after 15 minutes without a request from outside and gives all of the owner's servers 750 hours a month together. Prometheus normally asks a server for its numbers every few seconds or minutes. That would keep this one awake all month and use up those hours.

## Decision
The API counts and times requests with `prometheus-client`. When `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS` are set, it sends the totals itself: at start-up, every minute while it is awake, and once more when it stops. The store is Grafana Cloud's free plan. Render counts only requests from outside, so sending does not keep the server awake.

The numbers go out as OTLP over HTTP in JSON, written with the standard library in `backend/metrics_push.py`. Prometheus and Grafana Cloud both take it.

`/metrics` stays off in production, because it has no login. Labels hold only a closed set of values: route templates rather than addresses, known HTTP methods, status codes. No client address, ID or query string is recorded.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| The API sends its numbers (chosen) | The server still sleeps; no public route; nothing else to run | About 150 lines to maintain; a store that is down loses points |
| Grafana Cloud reads `/metrics` | Less code | Keeps the server awake all month; needs a login on the route |
| The OpenTelemetry packages | Also cover traces | Several more runtime packages in a small server, for one service |
| Prometheus' own remote write | Prometheus' native way | Needs protobuf and snappy packages |
| Prometheus on a computer of ours | No account | Sees nothing while that computer is off |

## Consequences
The owner keeps one account more, and one key in Render's settings. The free plan of Grafana Cloud keeps 14 days.

Counts live in one process and start at zero whenever the server wakes, which Prometheus allows for. Every usual series is sent as 0 before the first request, because Prometheus cannot see a rise from nothing to 1. All runs share one instance name, so they form one line. More than one worker would need the client's multiprocess mode.

Nothing arrives while the server sleeps. The dashboard calls that asleep. It cannot tell a sleeping server from one that is broken and does not start.

## Advisor notes
Not reviewed yet.
