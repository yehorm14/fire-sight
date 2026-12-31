# Monitoring

The API counts its requests, how long they take and how often they fail, and sends the numbers to Grafana Cloud while it is awake. This page says how to look at them, how to set it up, and how it works.

![The dashboard with a made-up week of traffic.](monitoring/dashboard.png)

_A made-up week of traffic._

Since 2026-12-28 only "Why this ward" asks the API. Everything else on the map is a static file on Vercel, so a quiet dashboard is normal and says nothing about the map.

## Watch the live server

You need a free [Grafana Cloud](https://grafana.com/auth/sign-up/create-user) account. It asks for no card.

1. In Grafana Cloud, open your stack and press **Configure** on the **OpenTelemetry** tile. Let it make a token. It then shows lines that start with `OTEL_EXPORTER_OTLP_`.
2. On Render, open the API's **Environment** page, choose **Add from .env**, paste those lines and save. The API restarts and starts to send. `OTEL_EXPORTER_OTLP_HEADERS` is a key: keep it out of the repository, issues and chats.
3. In your Grafana, choose **Dashboards**, **New**, **Import**, and upload [`monitoring/grafana/dashboards/server.json`](../monitoring/grafana/dashboards/server.json).

If nothing arrives, look for `metrics push failed` or `metrics are not sent` in Render's log. The first names the answer of the store: 401 means a wrong key. To stop, remove the two settings.

The free plan keeps the numbers for 14 days.

## What it can and cannot say

- **Asleep is normal.** Render's free plan switches the server off after 15 minutes without visitors. A server that is broken and never starts looks the same: open `/api/health` to tell them apart.
- **Hours awake** is this server's share of the 750 hours that all servers of the Render account have in a month.
- **Waking up is not in "Usual wait".** The server can only time a request once it runs. "Time to start" is its own part of the wait, and Render adds more before that.
- **Render's health checks** ask `/api/health` every few seconds. The dashboard leaves them out.

## Try it on your own computer

You need Docker running, and ports 8000, 9090 and 3000 free (stop a local `uvicorn` first). From the repository root:

```bash
docker compose -f monitoring/compose.yaml up --build
```

| Address | What it is |
|---|---|
| http://localhost:3000 | Grafana: the same dashboard. To change panels, sign in as `admin` with password `admin` |
| http://localhost:9090 | Prometheus: stored numbers, and a box to try queries |
| http://localhost:8000/metrics | The API's raw numbers |

Choose "Last 15 minutes" at the top right, and send test traffic from a second terminal:

```bash
while true; do
  curl -s -o /dev/null "http://localhost:8000/api/strategic/wards.geojson?source=model"
  curl -s -o /dev/null "http://localhost:8000/api/zones/top?n=20"
  curl -s -o /dev/null "http://localhost:8000/api/premises/not-a-premises"
  sleep 0.5
done
```

Then break it on purpose:

1. **The server goes to sleep:** `docker compose -f monitoring/compose.yaml stop api`. "Server now" turns to Asleep within two minutes. Bring it back with `start api`: the counters begin at zero again, and the totals on the dashboard still add up.
2. **The server is awake but failing:** `FIRE_SIGHT_MOCK_MODE=1 docker compose -f monitoring/compose.yaml up -d api`. Model requests now get a 503, "Fire data" shows Not ready and "Failed requests" climbs, while the server stays Awake. Being up and being useful are different checks. Undo it with the same command without `FIRE_SIGHT_MOCK_MODE=1`.

Stop with Ctrl+C. `docker compose -f monitoring/compose.yaml down -v` also deletes the stored numbers.

## How it works

```mermaid
flowchart LR
  B["Why this ward"] -->|requests| A["API on Render\ncounts and times each request"]
  A -->|"sends its totals every minute,\nwhile awake"| P["Prometheus in Grafana Cloud\nstores the history"]
  G["Grafana\ndraws the dashboard"] -->|"PromQL queries"| P
```

- **The API only keeps running totals** in memory, such as "196 requests so far". `backend/metrics.py` updates them around every request.
- **The live API sends them; the local one is asked.** Prometheus usually reads `/metrics` on a schedule, and does so in the local stack. On Render each read would be a visitor that keeps the server awake, so there `backend/metrics_push.py` sends the same numbers out ([ADR-014](decisions/ADR-014-prometheus-metrics.md)).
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
| `fire_sight_startup_seconds` | gauge | How long the program took to start |
| `process_*`, `python_info` | mixed | Memory, processor time and versions |

Three choices worth knowing:

- **Counter, gauge, histogram.** A counter only goes up, so you read its rise: `increase(fire_sight_http_requests_total[1h])` is the requests of an hour. A gauge goes up and down and is read as it is. A histogram counts requests into time bands, from which `histogram_quantile` estimates percentiles.
- **Percentiles, not averages.** If 99 requests take 5 ms and one takes 5 s, the average is about 55 ms, which describes neither. The 90th percentile is what nine out of ten requests stay under.
- **Route templates, not addresses.** Requests are labelled `/api/premises/{premises_id}`, never `/api/premises/P001`. Every distinct label value is another series to store, so labelling by address would let anyone fill the memory by inventing addresses. Unknown addresses share the label `unmatched`.

## Change the dashboard

Edit a panel in Grafana, export the dashboard as JSON and replace `monitoring/grafana/dashboards/server.json`. The local Grafana will not save over the file itself. `backend/tests/test_metrics.py` fails if a panel uses a metric that the API does not export.
