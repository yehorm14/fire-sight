# FireSight Backend

This backend provides the demo API for FireSight. It intentionally focuses on
our backend-owned app flow only:

```text
1. Strategic ward-level overview across Glasgow
2. City Centre high-risk premises overlay
3. Human-readable explanations for selected wards or premises
```

The ward map and premises overlay are served from files in `backend/data/`.
The "model" data source and the DataZone endpoints load precomputed output from
`data-pipeline/output/` (`glasgowzones.csv` and `glasgow_ward_forecasts.csv`,
written by `data-pipeline/run_model.py`) when `main.py` starts. The API does
not run the pipeline. If those CSVs are missing, the model endpoints return
empty results or 503.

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

From the repository root, with dependencies installed (`pip install -r backend/requirements.txt`):

```bash
python -m uvicorn main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Health check:

```text
http://127.0.0.1:8000/api/health
```

Interactive FastAPI docs:

```text
http://127.0.0.1:8000/docs
```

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

Model-data readiness, separate from `/api/health`. Returns 200 `{"ready": true, "mode": "model", "mock_mode_enabled": false, "problems": []}` when the committed CSVs pass `data_contract.py`, or 503 with `mode: "degraded"` and the problems (file names and fault kind only; parser detail goes to the server log). The report is computed once at startup, so fix the file and restart to clear it. With `FIRE_SIGHT_MOCK_MODE=1` it returns 200 with `mode: "mock"`.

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

Returns a human-readable explanation for a ward or premises.

Ward example:

```text
GET /api/explain?mode=ward&id=S13002976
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
  "text": "This premises is flagged as Priority 1 because it combines evacuation complexity, dense residential occupancy, and limited appliance access. City-centre demand and planned development pressure may affect prevention demand over the 6 months. This should be treated as a prevention-review and inspection-prioritisation signal, not an official safety judgement."
}
```

If `OPENAI_API_KEY` is available in `backend/.env`, the endpoint attempts to
use OpenAI. If the key is missing or the request fails, the backend returns a
safe fallback explanation.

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
```

`source=model` on the ward endpoints switches from the prototype scores in
`glasgow_wards.geojson` to pipeline-based scores and SFRS dwelling-fire forecasts.

## Configuration

Copy `.env.example` to `.env`:

```text
OPENAI_API_KEY   optional; without it /api/explain returns template text
OPENAI_MODEL     default gpt-4o-mini
CORS_ORIGINS     comma-separated allowed origins, default http://localhost:5173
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

The deprecated Model response keys `forecast_6mo`, `forecast_12mo` and `forecast_18mo` temporarily remain aliases for annual steps 1, 2 and 3. Update both the field lookup and its label. `forecast_lower` and `forecast_upper` alias only the first annual step. Historical CSVs can still be loaded. Both aliases are `null` for a point-only release.

Mock responses use `period_unit: month` with sample six-month bins ending at leads 6, 12 and 18, and have no calendar-year dates. The same mock values remain available under their original keys. `GET /api/explain` accepts a ward projection's `lead` to explain that period. An omitted lead uses the first projection and `lead=0` uses the baseline score. A versioned Model explanation also returns the selected `projection` and matching `forecast_release`.

### Ward evidence and DataZones

Model ward predictions include `last_observed_count` for `last_financial_year` from the SFRS
annual history. The `projections` array contains estimates for later financial years.

`GET /api/strategic/wards/{ward_id}/zones` returns the model DataZones assigned to a WD24 ward,
with stable 2011 DataZone IDs, names from the Scottish Government lookup, vulnerability scores,
and drivers. Results are ordered by score, then ID. Unknown ward IDs return 404. Unavailable
lookup or model data returns 503.
