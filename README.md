# Fire Sight

[![CI](https://github.com/yehorm14/fire-sight/actions/workflows/ci.yml/badge.svg)](https://github.com/yehorm14/fire-sight/actions/workflows/ci.yml)
![Python 3.13](https://img.shields.io/badge/python-3.13-3776AB?logo=python&logoColor=white)
![React 19](https://img.shields.io/badge/react-19-61DAFB?logo=react&logoColor=black)

A Glasgow fire-risk map for fire and rescue planners: ward risk scores, dwelling-fire forecasts and plain-language explanations.

**Live demo: [fire-sight-five.vercel.app](https://fire-sight-five.vercel.app)** (the free API can take about a minute to wake up on the first visit; see [Live demo](#live-demo)).

## Current Glasgow ward forecast

- SFRS best-fit ward observations cover 17 financial years from FY2009/10 through FY2025/26.
- Forecast targets are FY2026/27, FY2027/28 and FY2028/29.

The pooled Poisson model reduced ward-level mean absolute error, and its city-total bias averaged across all scored origins stayed within the 10% limit, but it was not promoted because its prediction intervals could not pass the coverage gate. Intervals are withheld: lead 1 failed calibration (over-coverage), and leads 2–3 cannot be evaluated until FY2026/27 and FY2028/29 observations exist. This release retains the recency-weighted linear trend for point forecasts. [Release manifest](data-pipeline/reference/ward_forecast_release.json) · [Model comparison](docs/CANDIDATE_FORECAST_EVALUATION.md#point-forecasts) · [Interval evaluation](docs/CANDIDATE_FORECAST_EVALUATION.md#empirical-prediction-ranges)

## The problem

Fire services cannot visit every home, so home fire safety visits have to go where they will help most. Fire risk is not spread evenly: it follows factors such as deprivation, overcrowding, poor heating and health vulnerability, and it changes over time. Fire Sight combines SIMD 2020 area indicators with Scottish Fire and Rescue Service dwelling-fire counts to score every Glasgow DataZone, forecast dwelling fires for each ward, and explain the result in plain language so planners can decide where to focus.

## Why it is useful

- Shows where to focus home fire safety visits, ranked by deprivation, housing and health indicators.
- Projects annual dwelling-fire counts for each ward using Scottish Fire and Rescue Service dwelling-fire records.
- Turns the numbers into three action points per ward, zone or premises.

## Features

- Map of the 23 Glasgow City wards coloured by baseline risk, with annual dwelling-fire forecasts.
- Mock or Model data source toggle; Model uses the pipeline scores and forecasts.
- Ranked list of the highest-risk DataZones (746 scored).
- Optional overlays for 14 illustrative city-centre premises and large events when an event source is configured.
- "Explain" panel using OpenAI when `OPENAI_API_KEY` is set and `EXPLAIN_LIVE_ENABLED=1`, template text otherwise (see [docs/DEPLOY.md](docs/DEPLOY.md)).
- Night mode.
- A [3D view of the whole city](#3d-city-view) at `/?view=3d`.

## 3D city view

Open `/?view=3d`: all 23 wards in 3D, with 61,470 building blocks on LiDAR terrain, dwelling fires by year (observed to FY2025/26, forecast to FY2028/29), SEPA flood extents and optional live council traffic. Everything drawn on the map also has a text form, and the Leaflet ward map stays the default. The view needs WebGL2 and no backend: it reads committed files from the frontend, streets from OpenFreeMap and, only while traffic is on, the council feed. A link with `traffic=1` switches traffic on when it opens.

SEPA's map shows where flood extents lie; it is not a forecast for any building or home, and no depth is shown.

Checks, from `frontend/fire_website` after `npm ci --ignore-scripts`:

```bash
npx vitest run src/components/City3D
npx playwright install chromium                      # once
npm run build && npm run check:city3d                # the built view in headless Chromium
npm run check:city3d-buildings                       # every building tile
python -m pytest -q ../../backend/tests/test_city3d_*.py   # data records and size budgets
```

To rebuild the data, run these from the repository root with [uv](https://docs.astral.sh/uv/). Each script pins its packages and the SHA-256 of its inputs. Before running them, place files by hand in the local cache for `floods.py` (SEPA's guidance PDFs) and `wards_text.py` (the OS Open Roads zip): see the [data contract](docs/CITY3D.md#rebuild).

```bash
uv run data-pipeline/city3d/buildings.py
uv run data-pipeline/city3d/terrain.py
uv run data-pipeline/city3d/floods.py
uv run data-pipeline/city3d/fires.py
uv run data-pipeline/city3d/wards_text.py
```

Design: [ADR-007](docs/decisions/ADR-007-maplibre-3d-view-beside-leaflet.md). Data credits: [Credits / Licence](#credits--licence).

## How it works

The data pipeline (`data-pipeline/`) turns SIMD 2020 and SFRS fire statistics into CSVs. The FastAPI backend (`backend/`) loads them with the ward and premises files and serves JSON. The React and Leaflet frontend (`frontend/fire_website/`) draws the map. Pipeline details: [docs/PIPELINE.md](docs/PIPELINE.md).

```mermaid
flowchart LR
    A["SIMD 2020 and SFRS<br/>raw data"] --> B["Data pipeline<br/>(pandas)"]
    B --> C["Output CSVs<br/>zones and ward forecasts"]
    C --> D["FastAPI backend<br/>(JSON API)"]
    E["Ward boundaries and<br/>sample premises"] --> D
    D --> F["React and Leaflet<br/>map"]
```

Choose a financial year on the opening dashboard, then select a ranked ward or choose **Explore the map** to start at city extent. In the explorer, use **Find a ward**, select a boundary, or open **Ranking** to see ward details. Changing the **Forecast year** updates the estimate. **Compare years** shows two annual estimates and their difference. Use **Pin ward for comparison** to keep a ward in view as you open another, or **Show evidence** to look up observations, baseline drivers, and the forecast source. **Show all Glasgow** returns to the city extent.

The baseline score and its colour key appear by default. Open **Layers** and select **Annual forecast count** to colour wards by the selected year's dwelling-fire estimates. The baseline score remains visible in ward details and the ranking. The Layers panel also shows the available premises and event overlays. [Forecast release notes](docs/PIPELINE.md#glasgow-ward-forecast-release).

The dashboard previews Glasgow’s ward boundaries and baseline scores. The explorer adds streets in light and dark styles, optional ward patterns, and a text list of all ward values under Ranking. Ward selection and forecasts stay available in boundaries-only mode and if street tiles fail. [Basemap configuration](docs/DEPLOY.md#street-basemap).

The Sample source, premises overlay and demo events use illustrative data. Model mode uses the pipeline output. Events from a configured feed are labelled separately.

## Live demo

**Live demo: [fire-sight-five.vercel.app](https://fire-sight-five.vercel.app)** (frontend on Vercel, API on the Render free plan at [fire-sight-api.onrender.com](https://fire-sight-api.onrender.com/api/ready)). The API sleeps when idle, so the first visit after a quiet spell can take about a minute to load forecasts; press Retry if a panel times out. No credentials or AI key are needed because explanations fall back to built-in text. The dashboard labels Model, Mock and illustrative premises/event data in a notice under the header.

To publish your own copy, follow the checklist in [docs/DEPLOY.md](docs/DEPLOY.md#publishing-the-demo-checklist) and verify it with `python scripts/smoke_check.py --api <api-url> --frontend <frontend-url>`.

## Tech stack

- Backend: Python 3.13, FastAPI, pandas, optional OpenAI API
- Frontend: React 19, Vite, Leaflet
- Data: SIMD 2020, SFRS fire statistics
- Tooling: pytest, GitHub Actions, Docker Compose, Prometheus, Grafana, Render and Vercel configs

## Run locally

Python 3.13 is required (CI and Render use it, and `.python-version` pins it). Older versions cannot install the pinned dependencies.

```bash
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn main:app --app-dir backend --port 8000   # terminal 1

cd frontend/fire_website && cp .env.example .env.local && npm ci && npm run dev   # terminal 2
```

Open http://localhost:5173. Environment variables and deployment: [docs/DEPLOY.md](docs/DEPLOY.md).

## Monitoring

With Docker running, this starts the API with Prometheus and a Grafana dashboard of its traffic, errors and response times:

```bash
docker compose -f monitoring/compose.yaml up --build
```

Open http://localhost:3000. How it works, and how to break it on purpose: [docs/MONITORING.md](docs/MONITORING.md).

## Tests

CI runs these checks, so run the same ones locally before you open a pull request:

```bash
python backend/data_contract.py       # committed model data and manifest
python -m pytest -q                   # pipeline and API tests

cd frontend/fire_website
npm ci --ignore-scripts
npm run lint
npm test
npm run build
```

## Team and my role

Built by Team 7 at the JPMorgan Chase Code for Good hackathon, April 2026: Illia, Monika, [Jack MacLeod](https://github.com/Jack-MacLeod1), Chris Johnson and Yehor Mykhailov (`yehorm14`).

At the hackathon, I built the original pandas pipeline that scores **746 Glasgow DataZones** using five SIMD 2020 indicators and projects annual dwelling-fire counts for **23 Glasgow wards** using 14 financial years of SFRS data. I also wrote the dataset downloader and wired the model output into the API, including the Mock/Model toggle and model-aware explanations.

After the hackathon I did the cleanup in this copy of the repo: tests, CI, deploy configs and documentation. The other four team members built the rest of the product between them, and I am grateful to Illia, Monika, Jack and Chris for it.

## Next steps

- Replace the sample premises and events with real data sources.
- Add seasonality and planned-development inputs to the forecasts. Known limits: [docs/PIPELINE.md](docs/PIPELINE.md).

## Credits / Licence

Fire Sight's original code is available under the [MIT License](LICENSE).

- Fire statistics by type of incident: Scottish Fire and Rescue Service, via [data.gov.scot](https://data.gov.scot/dataset/fire___type_of_incident).
- Dwelling fires by ward in the 3D view: [SFRS best-fit ward counts](https://www.firescotland.gov.uk/publications/document/?id=9990), Scottish Fire and Rescue Service and Scottish Government.
- Scottish Index of Multiple Deprivation 2020 (SIMD 2020v2): [Data Zone look-up](https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-data-zone-look-up/), Scottish Government; [indicator data](https://www.gov.scot/publications/scottish-index-of-multiple-deprivation-2020v2-indicator-data/), Scottish Government and Public Health Scotland.
- [2022 DataZone to electoral ward lookup](https://data.gov.scot/dataset/2022_data_zone_lookup/resource/81b010f5-0207-4ee5-bd2d-e7821aa6a3dc): Scottish Government.
- The sources above are used under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- [Ward boundaries](https://www.data.gov.uk/dataset/faf874fd-aee8-4ca0-a4a9-4c8885ba3e82/wards-may-2024-boundaries-uk-bgc): Office for National Statistics, [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Source: Office for National Statistics licensed under the Open Government Licence v3.0. Contains OS data © Crown copyright and database right 2024.

The [3D city view](#3d-city-view) also uses the sources below. The page shows the attribution, date and limits of each, except the coordinate shift grid, which is used only to build the data. The committed [source records](frontend/fire_website/public/data/city3d/sources) cover the datasets built into the repository; the live streets and traffic services are described in [liveSources.js](frontend/fire_website/src/components/City3D/credits/liveSources.js).

- Building blocks: Li, Q., Zhao, Q., Quintas Zon, M., Jablon, P. E., Wang, M., Hu, C., Ou, Y. and Sen, S. (2025), [Large-scale 3D building and tree datasets constructed from airborne LiDAR point clouds in Glasgow, UK](https://doi.org/10.5281/zenodo.15000747), Zenodo, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed by Fire Sight: footprints simplified, duplicates removed, cut into vector tiles.
- Terrain: [LiDAR for Scotland Phase 5 DTM](https://www.data.gov.uk/dataset/lidar-for-scotland-phase-5-dtm), [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains public sector information licensed under the Open Government Licence v3.0. Crown copyright Scottish Government and Fugro (2021).
- Flood extents: [SEPA flood maps](https://map.sepa.org.uk/server/rest/services/Open/Flood_Maps/MapServer), [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). ©SEPA 2025; this SEPA product is licenced under the Open Government Licence 3.0. Altered from SEPA's data: merged, cut to the Glasgow wards and rounded to map tiles; zoomed out, also simplified, with small patches left out. SEPA's [attribution statements](frontend/fire_website/public/data/city3d/floods/statements) name the data inside the maps.
- Street names in the text lists: OS Open Roads, release 2026-10, [OS OpenData licence](http://os.uk/opendata/licence). Contains Ordnance Survey data © Crown copyright and database right 2026.
- Coordinate shift used to build the data: OSTN15 grid from [PROJ-data](https://github.com/OSGeo/PROJ-data/tree/master/uk_os), derived from work by Ordnance Survey, [2-Clause BSD licence](https://opensource.org/licenses/bsd-license.php).
- Live traffic: Glasgow City Council, [Traffic API: real time movement](https://open-data-design-glasgowgis.hub.arcgis.com/documents/a3f0b3d4ec154dca9771e0fa4ede23ca), [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains public sector information licensed under the Open Government Licence v3.0. Source: Glasgow City Council.
- Streets, river and names on the map: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); tile schema [© OpenMapTiles](https://openmaptiles.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); served by [OpenFreeMap](https://openfreemap.org/).

The code ("Code") in this repository was created solely by the student teams during a coding competition hosted by JPMorgan Chase Bank, N.A. ("JPMC"). JPMC did not create or contribute to the development of the Code. This Code is provided AS IS and JPMC makes no warranty of any kind, express or implied, as to the Code, including but not limited to, merchantability, satisfactory quality, non-infringement, title or fitness for a particular purpose or use.
