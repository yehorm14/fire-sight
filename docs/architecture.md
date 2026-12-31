# Architecture

_Last updated: 2026-12-31_

## Overview
Fire Sight's goal: for any place in the UK, it shows where fires are likely, what is there, and how fire cover reaches it, from open data, and it shows how well each claim has held up ([ADR-017](decisions/ADR-017-one-goal-three-questions.md)). It serves fire and rescue staff and curious readers with the same map.

It started as a Glasgow map of dwelling fires, and this guide still describes that first part in the most detail. The UK forecast, the arrival times and the other layers are static files made by the pipeline and drawn by the page ([map](map.md), [features](features.md)).

For Glasgow, an offline Python pipeline turns public SIMD, housing and SFRS ward fire statistics into two committed releases: a vulnerability score for each of 746 DataZones and annual dwelling-fire forecasts (FY2026/27 to FY2028/29) for each of 23 wards. A read-only FastAPI service loads those files at startup and serves them as JSON and GeoJSON, with optional LLM explanations. A React and MapLibre frontend shows one map of the city, flat from high up and 3D closer in.

```mermaid
flowchart LR
  subgraph Offline["Offline (developer machine)"]
    SRC["Public sources\nSIMD 2020v2, NRS dwellings,\nSFRS ward series (pinned SHA-256)"]
    PIPE["data-pipeline/*.py\nrun_model.py, ward_forecasts.py,\nevaluators, audits"]
    OUT["Committed release\noutput/glasgowzones.csv\noutput/glasgow_ward_forecasts.csv\noutput/manifest.json\nreference/ward_forecast_release.json"]
    SRC --> PIPE --> OUT
  end
  subgraph Render["Render (fire-sight-api, 1 worker)"]
    LOAD["loaders.py + data_contract.py\nstartup load and hash checks"]
    API["main.py FastAPI router\n15 GET routes"]
    LOAD --> API
  end
  subgraph Vercel["Vercel (static)"]
    FE["frontend/fire_website\nReact 19 + Vite + MapLibre\nURL query-param state"]
  end
  OUT -->|git commit + deploy| LOAD
  BD["backend/data\nglasgow_wards.geojson\ncity_centre_premises.json"] --> LOAD
  FE -->|"GET /api/* (CORS_ORIGINS)"| API
  API -.->|"opt-in, bounded\nEXPLAIN_LIVE_ENABLED=1"| OAI["OpenAI chat completions"]
  FE --> TILES["OpenFreeMap streets"]
  CI["GitHub Actions CI\npip-audit, data contract,\npytest, npm lint/test/build"] -. checks .-> OUT
```

## Tech stack
| Layer | Technology | Version | Notes |
|---|---|---|---|
| API | FastAPI, uvicorn | 0.168.4, 0.58.0 | Python 3.13 (`render.yaml` sets 3.13.5) |
| API runtime deps | pydantic, openai, python-dotenv | 2.14.4, 3.74.1, 1.2.4 | No pandas at runtime since PR #125 |
| Pipeline | pandas, numpy, openpyxl, requests | 3.1.2, 2.5.5, 3.1.5, 2.34.2 | `data-pipeline/requirements.txt`; geopandas optional, undeclared |
| Tests (Python) | pytest, httpx | 9.2.0, 0.29.0 | Root `requirements.txt` |
| Frontend | React, Vite | 19.3, 8.4 | Node 22.x |
| Map | maplibre-gl | 6.22.0 (exact) | Lazy loaded, after the check for WebGL2 |
| Tests (frontend) | Vitest, Testing Library, jsdom | 5.1.2, 16.3, 31 | |
| CI | GitHub Actions | | `.github/workflows/ci.yml`, SHA-pinned actions, Dependabot |
| Hosting | Render (API), Vercel (frontend) | | Free tiers |

## Modules
| Module / path | Responsibility | Depends on | Tests |
|---|---|---|---|
| `backend/main.py` | Routes, explain logic and rate limits, import-time data globals, `create_app()` with lifespan (ward forecast release and readiness checks), CORS | loaders, data_contract, ward_aggregation, response_headers | `test_api.py`, `test_api_hardening.py`, `test_explain_provider.py` |
| `backend/loaders.py` | Load GeoJSON, premises, zones, ward forecasts, lookup; record problems instead of raising | model_csv | `test_startup_resilience.py` |
| `backend/data_contract.py` | Validate releases against manifest and release JSON; CLI writes the manifest | model_csv | `test_data_contract.py` |
| `backend/ward_aggregation.py` | DataZone to ward aggregation, high-score concentration | stdlib csv | `test_ward_aggregation.py` |
| `backend/metrics.py` | Prometheus metrics and the middleware that records requests (ADR-014) | prometheus-client | `test_metrics.py` |
| `backend/metrics_push.py` | Sends the metrics to Grafana Cloud every minute while the API is awake (ADR-014) | metrics | `test_metrics_push.py` |
| `backend/response_headers.py` | Security and cache headers, plain-text 500 | | `test_response_headers.py` |
| `data-pipeline/` | Download, score DataZones, forecast wards, evaluate, audit | pandas, openpyxl | via `backend/tests/test_*pipeline*.py` and others |
| `data-pipeline/uk_risk/` | UK fire risk by small area (ADR-009): downloads, model, sealed checks, release into `public/data/uk-risk/`. Drawn by the map, not read by the API. London buildings go into `public/data/uk-risk-buildings/` (ADR-010), drawn by the map from close by. [Guide](UK_RISK.md) | pandas, scikit-learn, shapely, pyogrio, pyproj | `test_uk_risk.py`, `uk_risk/run_checks.sh` |
| `frontend/fire_website/src/components/City3D/` | The page (ADR-008): MapLibre core, one folder per layer, text panels; reads static files in `public/data/city3d/`. `tilt.js` leans the map back with the zoom; `ward/` holds "Why this ward" (the only part that asks the API) and the model of the wards for browsers without WebGL2 | maplibre | co-located tests, `npm run check:city3d` |
| `src/components/glass/` | The glass and its colours, layout and breakpoints, the drop, the colour key, the ward choice, the menu, the logo pill, and `mapRoom.js`, which frames a ward clear of the glass. `styles.js` loads their styles in one fixed order | | co-located tests |
| `monitoring/` | Local Docker stack: the API, Prometheus and Grafana, and the dashboard that also works in Grafana Cloud ([guide](MONITORING.md)) | Docker | `test_metrics.py` (names, data source, ports) |
| `src/smoothness/`, `api/smoothness.js` | Measures how smooth a visit is; a function on Vercel passes the report to Grafana Cloud (ADR-015) | | `src/smoothness/*.test.js` |
| `scripts/smoke_check.py` | Post-deploy API and frontend check | | `test_smoke_check.py` |

## Data flow
1. **Release:** a developer runs `download_datasets.py`, then `run_model.py` (DataZone scores and ward forecasts), then `python backend/data_contract.py --write-manifest`, and commits the outputs. CI re-validates them on Linux and Windows.
2. **Startup:** at module import, `loaders.load_startup_data()` loads ward geometry, premises, DataZones and the ward lookup into module globals in `main.py` (tests rebind them with monkeypatch). The FastAPI lifespan then loads the ward forecast release, fingerprints the model sources and stores readiness problems on `app.state`. Neither step raises: faults become readiness problems. `/api/ready` returns 503 when any check fails; `/api/health` stays 200.
3. **Viewing a ward:** the map draws the released counts and forecasts from its own files, without the API. Opening "Why this ward" loads `/api/strategic/wards.geojson?source=model`, and its DataZones `/api/strategic/wards/{id}/zones`. The ward, year and camera are written to the URL.
4. **Explaining a ward:** `/api/explain?mode=ward&id=...&lead=...` returns template text, or live OpenAI text when enabled and within limits, with `source` and version fields.

## The map
One MapLibre map ([ADR-008](decisions/ADR-008-one-maplibre-map.md)). `data-pipeline/city3d/` builds static files from pinned public inputs into `frontend/fire_website/public/data/city3d/` ([data contract](CITY3D.md)).

```mermaid
flowchart LR
  IN["Pinned inputs\nbuilding footprints, LiDAR DTM,\nSEPA flood maps, OS Open Roads,\nreleased fire data"] --> B["data-pipeline/city3d/*.py"]
  B --> F["public/data/city3d/\ntiles, ward files, source records"]
  F --> V["components/City3D\nMapLibre map + text panels"]
  S["OpenFreeMap street style and tiles"] -.-> V
  T["Glasgow council traffic feed\n(only while its readings are on)"] -.-> V
```

- `CityView.jsx` owns the view state (URL query params) and the panels, which read the data files and never the map, so they work without WebGL2.
- `cityMap.js` owns the MapLibre map; `cityStyle.js` builds the whole style from the state, with one pure layer module per folder (`fires/`, `flood/`, `traffic/`). What moves is not in the style: `moving/movingLayer.js` draws it in a layer of its own.
- One failed layer never hides another. The map is made without the third-party street style and adds it when it arrives; a bad or missing one costs only the streets, with Retry.

## Data model
- **DataZone** (746, `glasgowzones.csv`): `zoneid`, `riskscore` 0 to 100, `riskrank`, five component values, `drivers` (Python-list string) and `score_contributions` (points out of 100 per component, Python-dict string), SIMD decile, plus seven always-blank legacy forecast columns.
- **Ward forecast** (23, `glasgow_ward_forecasts.csv`): `ward_id`, `ward_name`, `forecast_1yr..3yr`, blank interval columns (`interval_status=withheld_after_evaluation`), release metadata.
- **Ward geometry** (`backend/data/glasgow_wards.geojson`, WD24) and the DataZone to ward lookup (`data-pipeline/reference/datazone_ward_lookup.csv`).
- **Sample data:** 14 illustrative premises (`city_centre_premises.json`) and mock ward incident histories used by Sample mode.
- Provenance: `manifest.json` (per-file SHA-256) and `ward_forecast_release.json` (input, boundary and evaluation hashes).

## External services and config
| Service | Used for | Config (env var names only) |
|---|---|---|
| OpenAI | Optional live explanations | `OPENAI_API_KEY`, `OPENAI_MODEL`, `EXPLAIN_LIVE_ENABLED`, `EXPLAIN_*` limits |
| Render proxy | Client IP for rate limits | `FORWARDED_ALLOW_IPS` (`render.yaml`: loopback); hop positions and Cloudflare ranges in `backend/main.py` |
| Browser origin | CORS allow-list | `CORS_ORIGINS` |
| API behaviour | Sample-only mode, API docs | `FIRE_SIGHT_MOCK_MODE`, `FIRE_SIGHT_ENABLE_API_DOCS`, `RENDER`, `ENVIRONMENT` |
| Frontend | API base | `VITE_BACKEND_URL` |
| OpenFreeMap | Streets and names (OpenStreetMap data) | `VITE_MAP_BASEMAP=boundaries` leaves them out |
| Glasgow City Council traffic API | Optional live traffic, and the [log of readings](TRAFFIC_LOG.md) | none (hard-coded, attributed) |
| GitHub Actions | Runs the log of readings four times an hour | none (the token of the run) |
| `monitoring/` | Local Docker stack: the API, Prometheus and Grafana, and the dashboard that also works in Grafana Cloud ([guide](MONITORING.md)) | Docker | `test_metrics.py` (names, data source, ports) |

## Running and deploying
Locally: Python 3.13 venv, `pip install -r requirements.txt`, `python -m uvicorn main:app --app-dir backend --reload --port 8000`; in `frontend/fire_website`, `npm ci` and `npm run dev`. Deploy: Render builds from `render.yaml`; Vercel builds `frontend/fire_website`; then set `CORS_ORIGINS` and run `python scripts/smoke_check.py --api ... --frontend ...`. See `docs/DEPLOY.md`.

## Known limits
- Render free tier cold start (about 1 minute); one worker; in-process rate limits reset on restart and multiply with workers.
- Per-client explain limits depend on `X-Forwarded-For` on Render ending with client, Cloudflare edge and 10.x hop; other requests share one bucket. Re-check if the "may be shared" warning appears.
- `backend/main.py` (about 1,600 lines) and the large CSS files are hard to change safely.
- The forecast model is a simple per-ward trend on about 17 annual points; intervals are withheld; the pooled candidate is not promoted.
- The MapLibre chunk is about 1.09 MB and its worker 0.52 MB, before compression.
- Sample mode, the premises and the map modes of the API have no page that shows them since 2026-12-28.
