# FireSight Backend

This backend provides the demo API for FireSight. It intentionally focuses on
our backend-owned app flow only:

```text
1. Strategic ward-level overview across Glasgow
2. City Centre high-risk premises overlay
3. Human-readable explanations for selected wards, DataZones or premises
```

The ward map and premises overlay are served from files in `backend/data/`.
The "model" data source and the DataZone endpoints load precomputed output from
`data-pipeline/output/` (`glasgowzones.csv` and `glasgow_ward_forecasts.csv`,
written by `data-pipeline/run_model.py`) when `main.py` starts. The API does
not run the pipeline. Missing or unusable model data is reported by
[`/api/ready`](#get-apiready), and model requests that cannot be served return 503.

## Data Files

Strategic ward map:

```text
backend/data/glasgow_wards.geojson
```

This contains 23 official Glasgow ward polygons. The frontend uses the
`geometry` field to draw ward shapes and the `properties` field for scores,
drivers, and forecast-style fields.

City Centre premises overlay:

```text
backend/data/city_centre_premises.json
```

This contains 14 illustrative, synthetic premises markers focused on Glasgow City
Centre. They are not real buildings or real inspection data. Areas covered:

```text
Anderston/City/Yorkhill
Calton
Merchant City
George Square
Cowcaddens
Garnethill
Saltmarket
```

The premises layer demonstrates how the app could expand from area-level
planning into building-level prevention and inspection prioritisation.

## Running Locally

Python 3.13 is required (CI and Render use it, and the repository's `.python-version` pins it). Older
versions cannot install the pinned dependencies. From the repository root, create a virtual environment
and install the backend pins:

```bash
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt   # or requirements.txt for the pipeline and tests too
python -m uvicorn main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Health check:

```text
http://127.0.0.1:8000/api/health
```

Interactive FastAPI docs (`/docs`, `/redoc` and `/openapi.json`):

```text
http://127.0.0.1:8000/docs
```

These routes are served by default in local development. In production (when `RENDER` is set or
`ENVIRONMENT=production`) they are off and return 404 unless `FIRE_SIGHT_ENABLE_API_DOCS=1`.

## Frontend Contract

React should use these endpoints:

```text
GET http://localhost:8000/api/strategic/wards.geojson
GET http://localhost:8000/api/premises?focus=city-centre
GET http://localhost:8000/api/explain?mode=premises&id=P001
```

Suggested UI:

```text
Base layer: 23 ward polygons
Toggle: Show High-Risk Premises
Overlay: City Centre premises markers
Popup: score, premises type, inspection priority, drivers, recommended intervention
AI button: Explain this risk
```

## Endpoints

### `GET /api/health`

Returns backend status and loaded dataset counts.

Example:

```json
{
  "status": "ok",
  "wards_loaded": 23,
  "premises_loaded": 14,
  "zones_loaded": 746,
  "prediction_model": "recency_weighted_linear_trend",
  "prediction_models": {
    "mock": "linear_trend_forecast",
    "model": "recency_weighted_linear_trend"
  }
}
```

`prediction_model` is the model behind the annual ward forecasts (`?source=model`); it falls back to `linear_trend_forecast` when no ward forecasts loaded. `prediction_models` lists both, selected per request by `?source=`. Liveness never depends on data files: a malformed ward, premises, zone or lookup file is recorded at startup and reported by `/api/ready` instead.

### `GET /api/ready`

Model-data readiness is separate from `/api/health`. A healthy model returns
200 with `{"ready": true, "mode": "model", "mock_mode_enabled": false, "problems": []}`.
Missing, malformed or unvalidated model data returns 503 with `"mode": "degraded"`
and a list of data problems. Parser details go to the server log. The file
checks run at startup, so restart after correcting an artefact. With
`FIRE_SIGHT_MOCK_MODE=1`, readiness returns 200 in `"mock"` mode and includes
any model-data problems in the report. In that sample-only mode model data is never
served, even when it is installed and valid: `/api/status` reports `model_loaded: false`
and model requests return the structured `model_unavailable` 503.

Each released input is verified once at startup: the DataZone scores against their
manifest digest and schema, and the DataZone-to-ward lookup against the digest,
row count and vintages (DZ2011 to WD24) pinned under `ward_lookup` in
`data-pipeline/output/manifest.json`, plus exact coverage of the scored DataZones and
wards. Endpoints built on an input that fails verification (model ward GeoJSON and
lists, ward zones, `/api/zones*` and model explanations) return the structured
`model_unavailable` 503, and `/api/status` reports `model_loaded: false`. An absent
lookup is not a failure: the separately labelled SIMD-decile proxy is served. A present
lookup that fails verification is never used.

### `GET /api/modes`

Returns the two frontend modes:

```text
strategic = ward-level planning map
premises = City Centre high-risk premises overlay
```

### `GET /api/strategic/wards`

Returns a compact list of 23 wards with:

```text
id
name
ward_id
ward_name
risk_score
risk_band
zone_count
high_zone_count
drivers
prediction
```

### `GET /api/strategic/wards.geojson`

Returns the full ward GeoJSON for the map.

Each ward feature includes:

```text
geometry
properties.ward_id
properties.ward_name
properties.risk_score
properties.risk_band
properties.zone_count
properties.high_zone_count
properties.drivers
properties.prediction
```

In model mode, `drivers` names the components with the largest measured score contributions, and
`score_contributions` lists every component that adds points as `{"component", "points"}`, largest
first. Points are out of 100: a ward's points are the population-weighted mean of its DataZones'
points, so they add up to the ward score before rounding. Components with zero points or no data are
omitted. Contributions describe how the index is built, not causes of fires.

Ward summaries and features report `zone_count` for mapped DataZones with a valid model score, and
`high_zone_count` for those scoring at least 75/100. The counts disregard population weights.
A measured zero is returned as `0`. Both counts are `null` for sample wards and model wards without
a geographic aggregate.

### `GET /api/strategic/wards/{ward_id}`

Returns one full ward GeoJSON feature.

Example:

```text
GET /api/strategic/wards/S13002976
```

### `GET /api/premises`

Returns City Centre premises markers.

Useful filters:

```text
GET /api/premises?focus=city-centre
GET /api/premises?ward_id=S13002976
GET /api/premises?risk_band=high
```

Each premises record includes:

```text
id
name
lat
lng
ward_id
ward_name
premises_type
primary_risk_type
risk_score
risk_band
inspection_priority
drivers
future_pressure
recommended_intervention
```

### `GET /api/premises/{premises_id}`

Returns one premises marker.

Example:

```text
GET /api/premises/P001
```

### `GET /api/explain`

Returns a human-readable explanation for a ward, DataZone or premises. DataZone
explanations describe the baseline vulnerability score and its largest measured score contributions.
Annual dwelling-fire forecasts are published at ward level.

Ward example:

```text
GET /api/explain?mode=ward&id=S13002976&source=model&lead=1
```

DataZone example:

```text
GET /api/explain?mode=zone&id=S01009758
```

Premises example:

```text
GET /api/explain?mode=premises&id=P001
```

Response shape:

```json
{
  "id": "P001",
  "mode": "premises",
  "source": "fallback",
  "data_source": "mock",
  "source_version": "sample",
  "text": "• Key intervention: Prioritise for Home Fire Safety Visit campaign and review high-rise operational intelligence.\n• Inspection priority: Priority 1 for High-rise residential block, Anderston. Risk drivers: evacuation complexity, dense residential occupancy, limited appliance access.\n• Future pressure over 6 months: City-centre demand and planned development pressure. This is an inspection-prioritisation signal, not an official safety judgement."
}
```

`source` identifies how the explanation was written (`live` or `fallback`).
`data_source` identifies the data (`model` or `mock`). `source_version` is
`sample` for sample data and identifies the loaded artefacts for model data.
`/api/status` reports the same model `source_version` (or `null` when model data cannot
be served). The frontend adds it to the ward GeoJSON address as `version`, so cached
map data is reused only within one release, and it refuses to show map data or an
explanation whose version, source, ward or financial year differs from what is on screen.
A published annual model ward explanation also includes `forecast_release`
and the selected `projection`. [Ward projections](#ward-projections)

Live explanations require both `EXPLAIN_LIVE_ENABLED=1` and `OPENAI_API_KEY`.
Otherwise, or if the provider is unavailable, the API returns template text.

Important wording rule:

```text
Never say a building is unsafe.
Say it is flagged for prevention review or inspection prioritisation.
```

## Other Endpoints

```text
GET /api/status               model and forecast load status
GET /api/modes                the two map modes
GET /api/zones?top=N          746 Glasgow DataZones with risk scores (from the pipeline)
GET /api/zones/top?n=20       highest-risk DataZones
GET /api/zones/{zoneid}       one DataZone
GET /metrics                  Prometheus metrics, off in production by default (docs/MONITORING.md)
```

`source=model` on the ward endpoints switches from the prototype scores in
`glasgow_wards.geojson` to pipeline-based scores and SFRS dwelling-fire forecasts.

## Configuration

Copy `.env.example` to `backend/.env` (loaded at startup; variables already set in the environment
take precedence). These are every environment variable the backend reads. Limits, proxy setup and
deployment details are in [docs/DEPLOY.md](../docs/DEPLOY.md#environment-variables).

```text
CORS_ORIGINS                   comma-separated allowed origins, defaults to localhost and 127.0.0.1 on port 5173
FIRE_SIGHT_MOCK_MODE           1 to deliberately serve sample data only (/api/ready reports mode "mock"); default unset
FIRE_SIGHT_ENABLE_API_DOCS     1 to serve /docs, /redoc and /openapi.json in production; local development serves them by default
FIRE_SIGHT_ENABLE_METRICS      1 to serve /metrics in production, 0 to turn it off locally; local development serves it by default
OTEL_EXPORTER_OTLP_ENDPOINT    where to send the metrics every minute, for example Grafana Cloud; default unset, which sends nothing
OTEL_EXPORTER_OTLP_HEADERS     the key for it (secret)
RENDER, ENVIRONMENT            production is detected when RENDER is set (Render sets it) or ENVIRONMENT=production
EXPLAIN_LIVE_ENABLED           defaults to 0 (template explanations); 1 allows live provider calls
OPENAI_API_KEY                 required when live explanations are enabled
OPENAI_MODEL                   default gpt-4o-mini
EXPLAIN_CLIENT_LIMIT           provider calls per client address per window, default 5
EXPLAIN_CLIENT_WINDOW_SECONDS  length of that window in seconds, default 60
EXPLAIN_CLIENT_DAILY_LIMIT     provider calls per client address per rolling 24 h, default 15, never above EXPLAIN_DAILY_BUDGET
EXPLAIN_MAX_CONCURRENCY        provider calls in flight at once, default 2
EXPLAIN_DAILY_BUDGET           provider calls per rolling 24 h across all clients, default 200
FORWARDED_ALLOW_IPS            trusted proxy IPs or CIDRs, read by uvicorn and the app; never "*". Required on Render before live explanations
EXPLAIN_LOG_CLIENT_IDENTITY    temporary: 1 logs resolved client addresses (personal data) while discovering the proxy CIDR
```

## Tests

From the repository root: `python -m pytest -q`.

## Fire-Service Language Used

The backend data uses terms such as:

```text
prevention priority
premises risk profile
Home Fire Safety Visit
inspection priority
operational intelligence
mobilisation demand
evacuation complexity
high-risk premises
dwelling fire risk
false alarm demand
community safety intervention
```

These terms help the demo sound closer to a fire and rescue planning workflow
without claiming official operational certainty.


## Ward projections

In Model mode, use `properties.prediction.projections` from the ward GeoJSON or ward detail endpoint. Each entry carries a `lead` (1, 2 or 3 financial years after `last_financial_year`), `financial_year`, `forecast`, `lower` and `upper`. Values describe dwelling fires in that financial year. `period_unit` is `financial_year`. Check `source`, `first_financial_year`, `last_financial_year` and `years_of_data` for provenance. The current release attaches `forecast_release` with the observation source, boundary edition, model version, issue date and target periods. `interval_status: withheld_after_evaluation` means both bounds, `interval_method`, `interval_nominal_level` and `range_method` are `null`. Older annual artifacts can report `range_method: residual_spread` for historical fit error.

The deprecated Model response keys `forecast_6mo`, `forecast_12mo` and `forecast_18mo` temporarily remain aliases for annual steps 1, 2 and 3. Update both the field lookup and its label. `forecast_lower` and `forecast_upper` alias only the first annual step. Historical CSVs can still be loaded. Both bounds are `null` for a point-only release.

Mock responses use `period_unit: month` with sample six-month bins ending at leads 6, 12 and 18, and have no calendar-year dates. The same mock values remain available under their original keys. `GET /api/explain` accepts a ward projection's `lead` to explain that period. An omitted lead uses the first projection and `lead=0` uses the baseline score. A versioned Model explanation also returns the selected `projection` and matching `forecast_release`.

### Ward evidence and DataZones

Model ward predictions include `last_observed_count` for `last_financial_year` from the SFRS
annual history. The `projections` array contains estimates for later financial years.

`GET /api/strategic/wards/{ward_id}/zones` returns `data_source`,
`source_version`, `ward_id`, `datazone_vintage`, `ward_vintage` and a `zones`
array. Each scored member has a stable 2011 `datazone_id`, a `name` from the
Scottish Government lookup when available, a `risk_score`, `drivers` and
`score_contributions` (the DataZone's points out of 100 per component, as in `/api/zones`).
Members are ordered by descending score, then ID. Unknown ward IDs return
404. Unavailable lookup or model data returns 503.
