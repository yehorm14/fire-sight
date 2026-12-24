# Monitoring

The API can report how many requests it answers, how fast, and how often it fails. This page starts the dashboard on your own computer and explains the parts.

![The Grafana dashboard with test traffic. The API was stopped briefly, then restarted without model data, so half of its answers are errors.](monitoring/dashboard.png)

_Test traffic. Near the end the API was stopped, then started without model data: up, but failing half of its requests._

## Start it

You need Docker running, and ports 8000, 9090 and 3000 free (stop a local `uvicorn` first). From the repository root:

```bash
docker compose -f monitoring/compose.yaml up --build
```

| Address | What it is |
|---|---|
| http://localhost:3000 | Grafana: the dashboard. To change panels, sign in as `admin` with password `admin` |
| http://localhost:9090 | Prometheus: stored numbers, and a box to try queries |
| http://localhost:8000/metrics | The API's raw numbers |

The dashboard is empty until something uses the API. Either run the frontend as usual (it already calls port 8000) or send test traffic from a second terminal:

```bash
while true; do
  curl -s -o /dev/null "http://localhost:8000/api/strategic/wards.geojson?source=model"
  curl -s -o /dev/null "http://localhost:8000/api/zones/top?n=20"
  curl -s -o /dev/null "http://localhost:8000/api/premises/not-a-premises"
  sleep 0.5
done
```

Stop with Ctrl+C. `docker compose -f monitoring/compose.yaml down -v` also deletes the stored numbers.

## How it works

```mermaid
flowchart LR
  B["Browser or curl"] -->|requests| A["API\ncounts and times each request"]
  P["Prometheus\nstores the history"] -->|"reads /metrics every 5 s"| A
  G["Grafana\ndraws the dashboard"] -->|"PromQL queries"| P
```

- **The API only keeps running totals** in memory, such as "196 requests so far". `backend/metrics.py` updates them around every request.
- **Prometheus pulls.** It reads `/metrics` on a schedule and stores each reading with its time. If a read fails, it records that the API is down.
- **Grafana stores no measurements.** Each panel is a query to Prometheus. The dashboard is a file in the repository, so changes to it are reviewed like code.

## What is measured

| Metric | Type | Answers |
|---|---|---|
| `fire_sight_http_requests_total` | counter | How many requests, by method, route and status |
| `fire_sight_http_request_duration_seconds` | histogram | How long requests take, by method and route |
| `fire_sight_http_requests_in_progress` | gauge | How many are being answered now |
| `fire_sight_explanations_total` | counter | Explanations served, as template or live text |
| `fire_sight_model_ready` | gauge | Can the API serve model data (1) or not (0) |
| `fire_sight_records_loaded` | gauge | Records in memory, by dataset |
| `process_*`, `python_*` | mixed | Memory, processor time and garbage collection |

Three choices worth knowing:

- **Counter, gauge, histogram.** A counter only goes up, so you read its speed: `rate(fire_sight_http_requests_total[1m])` is requests per second. A gauge goes up and down and is read as it is. A histogram counts requests into time bands, from which `histogram_quantile` estimates percentiles.
- **Percentiles, not averages.** If 99 requests take 5 ms and one takes 5 s, the average is about 55 ms, which describes neither. The 95th and 99th percentiles show what the slowest requests are like.
- **Route templates, not addresses.** Requests are labelled `/api/premises/{premises_id}`, never `/api/premises/P001`. Every distinct label value is another series to store, so labelling by address would let anyone fill the memory by inventing addresses. Unknown addresses share the label `unmatched`.

## Break it on purpose

Keep the test traffic running and watch the dashboard.

1. **The API goes down:** `docker compose -f monitoring/compose.yaml stop api`. "API" turns to Down within about 10 seconds. Bring it back with `start api`: the counters restart from zero, and `rate()` allows for that.
2. **The API is up but failing:** `FIRE_SIGHT_MOCK_MODE=1 docker compose -f monitoring/compose.yaml up -d api`. Model requests now get a 503, "Model data" shows Not ready and "Server errors" climbs, while "API" stays Up. Being up and being useful are different checks. Undo it with the same command without `FIRE_SIGHT_MOCK_MODE=1`.

## Why metrics are off on Render

`/metrics` has no login, and the live API is public. In production it returns 404 unless `FIRE_SIGHT_ENABLE_METRICS=1` ([ADR-008](decisions/ADR-008-prometheus-metrics.md)), so the live demo is not monitored by this setup. That would need a login on the route and somewhere to run Prometheus.

## Change the dashboard

Sign in to Grafana, edit a panel, then export the dashboard as JSON and replace `monitoring/grafana/dashboards/fire-sight.json`. Grafana will not save over the file itself. `backend/tests/test_metrics.py` fails if a panel uses a metric that the API does not export.
