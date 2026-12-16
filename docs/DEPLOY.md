# Deploying and configuration

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_BACKEND_URL` | frontend `.env.local` | API base URL. Local development defaults to `http://localhost:8000`. Production displays a configuration error if unset. |
| `VITE_MAP_BASEMAP` | frontend, optional | Set to `boundaries` to use ward geometry without external tiles |
| `VITE_MAP_TILE_URL`, `VITE_MAP_TILE_ATTRIBUTION` | frontend, optional | Browser tile URL template and required provider attribution. Set both to use a custom raster provider in the light theme |
| `VITE_EVENTS_API_URL` | frontend, optional | External events feed. Leave unset to hide events |
| `VITE_EVENTS_DEMO` | frontend, optional | Set to `true` to show labelled sample events in place of the external feed |
| `CORS_ORIGINS` | backend | Comma-separated allowed origins, default `http://localhost:5173,http://127.0.0.1:5173` |
| `FIRE_SIGHT_MOCK_MODE` | backend, optional | Set to `1` to deliberately serve sample data only. `/api/ready` then reports `mode: "mock"` (see [readiness](#liveness-and-model-data-readiness)) |
| `RENDER`, `ENVIRONMENT` | backend, set by the platform | Production is detected when `RENDER` is set (Render sets it) or `ENVIRONMENT=production`. Production turns off the API docs and warns when `CORS_ORIGINS` is unset. On Render, an unset `FORWARDED_ALLOW_IPS` also keeps live explanations off |
| `FIRE_SIGHT_ENABLE_API_DOCS` | backend, optional | Set to `1` to serve `/docs`, `/redoc` and `/openapi.json` when `RENDER` is set or `ENVIRONMENT=production`. Local development serves these routes by default. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | backend, optional | Live explanations, model defaults to `gpt-4o-mini`. A key alone does nothing: also set `EXPLAIN_LIVE_ENABLED=1` |
| `EXPLAIN_LIVE_ENABLED` | backend, optional | Default off: `/api/explain` serves templates only and never calls the provider. Set `1` to allow live calls |
| `EXPLAIN_CLIENT_LIMIT`, `EXPLAIN_CLIENT_WINDOW_SECONDS` | backend, optional | Provider calls per client address per window, default 5 per 60 s. The address is the one uvicorn resolves (see `FORWARDED_ALLOW_IPS`) |
| `FORWARDED_ALLOW_IPS` | backend, required on Render before enabling live explanations | Comma-separated IP addresses or CIDRs of trusted proxies. Uvicorn reads this from the environment and defaults to `127.0.0.1` when unset. |
| `EXPLAIN_LOG_CLIENT_IDENTITY` | backend, temporary | Set `1` only while discovering Render's proxy CIDR (see below): logs the resolved client address and the tail of `X-Forwarded-For` per explain request (capped at 20 lines per process). Logs IP addresses, so unset it afterwards |
| `EXPLAIN_MAX_CONCURRENCY` | backend, optional | Provider calls in flight at once, default 2 |
| `EXPLAIN_DAILY_BUDGET` | backend, optional | Provider calls per rolling 24 h across all clients, default 200 |

Live explanations reserve one upstream attempt before calling the provider. Automatic SDK retries are disabled. Failures before the provider is reached (the `openai` import or client configuration errors) are not charged, but every request actually sent to the provider counts toward the budget, including 401, 404, 429, 5xx and timeouts. Provider failures are logged as `explain provider failed: <ExceptionClass>` (class name only, never the key, prompt or message), and a missing SDK is logged once. Requests over a limit or already in flight receive template text (`source: "fallback"`). Successful cache hits are free. Cache keys use the resolved data source/version, record, effective period, and model.

The Render blueprint runs one worker and leaves live calls disabled. Limits are measured in provider requests, not currency. Counters reset on process restart and are independent across workers and replicas. For a multi-worker or multi-replica deployment, keep live explanations disabled until quotas and concurrency are enforced by a shared service. Use a dedicated provider project with appropriate limits for additional spending control. Per-client quotas use the client address as resolved by uvicorn's proxy-headers handling, so they are only per real client once `FORWARDED_ALLOW_IPS` is set correctly (see below). Until then every visitor shares the proxy's address and the limit is effectively global. CORS is unrelated to provider admission.

### Per-client identity behind Render's proxy

uvicorn only trusts `X-Forwarded-For` when the direct peer is listed in `FORWARDED_ALLOW_IPS` (default `127.0.0.1`). It then takes the right-most entry that is not itself trusted, which is the address Render's proxy appended. The app does not parse `X-Forwarded-For` itself. Never set `FORWARDED_ALLOW_IPS="*"`: uvicorn would then use the left-most entry, which the client controls, and the limit becomes trivially spoofable.

Set `FORWARDED_ALLOW_IPS` through the environment so both the app and Uvicorn read the same rules. A wildcard, a network with a `/0` prefix or an invalid entry disables live explanations and logs a startup warning. Render also requires an explicit allowlist before live explanations can be enabled. Resolved IPv6 addresses are bucketed by /64 (IPv4-mapped ones as IPv4), because one subscriber normally holds a whole /64.

TODO(#91): the Render proxy CIDR has not been discovered yet, so `FORWARDED_ALLOW_IPS` is not set in `render.yaml` and live explanations cannot be enabled. One-time steps:

1. With `EXPLAIN_LIVE_ENABLED` still `0`, set `EXPLAIN_LOG_CLIENT_IDENTITY=1` in the Render dashboard and redeploy. Each `/api/explain` request then logs `explain client identity: resolved=... x_forwarded_for_count=N x_forwarded_for_tail=[...] x_forwarded_for_lines=N other_forwarding_headers=[...]`: the address uvicorn resolved (the peer, while `FORWARDED_ALLOW_IPS` is unset), the number of `X-Forwarded-For` entries and lines, the right-most three entries (truncated, the left ones are client-controlled), and the names (not values) of other forwarding headers such as `cf-connecting-ip`. These are client IP addresses (personal data): the log is capped at 20 lines per process, but still unset the flag as soon as you have the answer. The request must reach the explain route with a valid ward and period, for example `/api/explain?mode=ward&id=S13002971&source=model&lead=1`.
2. Call the service from two different networks. Record the peer address range Render connects from (and its exact form, since an IPv4-mapped IPv6 peer does not match an IPv4 CIDR) and the shape of `X-Forwarded-For`.
3. Edge-hop check: if the right-most `X-Forwarded-For` entry is not the caller's own address but an edge or CDN address (or `cf-connecting-ip` and similar headers appear), trusting only Render's internal range would resolve every visitor to the edge address and the limit would stay effectively shared. Find the edge ranges too and trust those as well. The app logs a one-time warning ("explain client identity may be shared") when forwarding headers disagree with the resolved address.
4. Set `FORWARDED_ALLOW_IPS=<those CIDRs>` (comma-separated) in the Render dashboard (preferred, so it can be overridden without a code change) or in `render.yaml`, and redeploy. Never `*`.
5. Check that the two networks get separate buckets, that a forged `X-Forwarded-For: 1.2.3.4` prefix sent by the client does not change the bucket, and that sending two separate `X-Forwarded-For` header lines does not either (uvicorn 0.55 joins repeated lines; re-check after a uvicorn upgrade). No "may be shared" warning should appear.
6. Unset `EXPLAIN_LOG_CLIENT_IDENTITY`. Check whether Render can delete the discovery log lines; if not, note the log retention period. Record the CIDRs and the date here: `CIDR: <unknown>, verified: <date>`.
7. Only then set `EXPLAIN_LIVE_ENABLED=1`. Re-check this section if Render's network ranges change: a stale CIDR silently puts every visitor back in one bucket, which the one-time warning above is meant to surface.

`backend/tests/test_explain_provider.py` covers the app side of this (separate buckets per forwarded address, forged left-most entries and repeated header lines ignored, untrusted peers cannot set their identity, fail-closed configuration, startup and drift warnings, capped identity log) using uvicorn's real middleware with a CIDR.

Copy `backend/.env.example` to `backend/.env` and `frontend/fire_website/.env.example` to `.env.local`.

## Event feed format

The feed returns a JSON array or an object containing an `events` array. An invalid response shape shows an error with retry. Individual invalid entries are skipped so valid events in the same response still appear.

Use `YYYY-MM-DD` for a whole calendar day in the viewer's local time or an ISO timestamp such as `2026-11-26T18:00:00Z` for a timed event. A timestamp without an offset uses the viewer's local time. An optional `endDate` gives a range. A date-only end includes the entire final calendar day.

The browser bounds the feed (`frontend/fire_website/src/components/Map/EventLayer.jsx`). A response over 1,000,000 bytes is refused: a larger `Content-Length` is rejected before reading, and without that header the download stops once it passes the limit. The map then shows "The events feed is too large to show." with Retry. Only the first 5,000 entries are read, and at most 200 markers are drawn for the selected window; when either cap applies, a status message says the map shows a subset. The ward explorer keeps working whatever the feed returns.

## Backend on Render

`render.yaml` defines the service. Set `CORS_ORIGINS` to your frontend URL, for example `https://<your-frontend-host>` (the exact origin, no trailing slash). If it is unset, the API only accepts requests from localhost, the browser blocks the deployed frontend, and the API logs a startup warning.

### Runtime dependencies (hash-locked)

Render runs `pip install --require-hashes -r backend/requirements.txt`. That file is a lock: every runtime package, transitive ones included, pinned with SHA-256 hashes for Python 3.13. It is compiled from the direct pins in `backend/requirements.in` and holds no pipeline or test packages (those stay in `data-pipeline/requirements.txt` and the root `requirements.txt`, which takes `backend/requirements.in`). The CI `runtime` job installs the same lock the same way into a clean environment, imports the app, and runs `pip-audit` against that environment.

To change a runtime dependency, edit `backend/requirements.in`, then regenerate the lock from the repository root with [uv](https://docs.astral.sh/uv/):

```bash
uv pip compile --generate-hashes --universal --python-version 3.13 backend/requirements.in -o backend/requirements.txt
```

`--universal` keeps the output the same on macOS, Linux and Windows. To refresh transitive versions without changing direct pins, add `--upgrade`. Review the diff: new packages under `# via` lines, version jumps, and that no pipeline or test package appears (`backend/tests/test_runtime_lock.py` checks the hashes, the direct pins and the exclusions). Dependabot's weekly pip updates cover `/backend` and regenerate the lock from the command in its header; if a Dependabot PR changes only `requirements.in`, that test fails until the lock is regenerated.

The backend adds `X-Content-Type-Options: nosniff`. Successful GET responses for the public ward, DataZone and premises lists, ward GeoJSON and map modes are cacheable for five minutes, with `Vary: Origin` on every cacheable response. The remaining responses use `Cache-Control: no-store`, including the root route and any enabled API docs.

## Frontend on Vercel

Set the project root to `frontend/fire_website` and `VITE_BACKEND_URL` to the Render URL, then redeploy. Configure the frontend values in the Vercel build environment so Vite and `vercel.mjs` receive the same settings.

**Every `VITE_*` value is public.** Vite includes exposed values in the downloaded browser build. Keep provider secrets on the backend. Restrict a token intended for browser tile use to your deployed domain, or proxy it where the provider permits.

The Vercel configuration adds a Content Security Policy, HSTS, frame protection, nosniff, a referrer policy and a permissions policy to every frontend path. The policy allows the configured backend and active event feed, and the tile origins needed by the configured basemap. Supply HTTPS URLs with DNS hostnames or site-relative paths for same-origin services. If a provider redirects browser requests to a different origin, choose its direct endpoint or serve it through an approved same-origin proxy. The bundled MapLibre worker is served by the frontend origin. [Vercel configuration](https://vercel.com/docs/project-configuration/vercel-ts) · [MapLibre CSP directives](https://maplibre.org/maplibre-gl-js/docs/#csp-directives)

### Street basemap

The default uses OpenFreeMap Liberty in the light theme and OpenFreeMap Dark in the night theme. The styles use OpenStreetMap vector data through MapLibre's Leaflet adapter. Night mode increases street-label contrast and distinguishes water from land. OpenFreeMap's public service requires no account or key. Review its [FAQ](https://openfreemap.org/) and keep the linked map credits visible. The service is best effort and the vector renderer requires WebGL 2.

To use a custom light raster basemap, set `VITE_MAP_TILE_URL` to the browser tile template and `VITE_MAP_TILE_ATTRIBUTION` to its required credit and rebuild. For a template containing `{s}`, set `VITE_MAP_TILE_SUBDOMAINS` to the provider's comma-separated list if it differs from `a,b,c`. The browser and the Content Security Policy use the same list. Night mode still uses OpenFreeMap Dark. Include the provider's full credit and linked OpenStreetMap attribution when using OpenStreetMap-based tiles. The attribution is shown as plain text. Write each link as `<a href="https://example.com/credit">Provider</a>`. The site keeps HTTPS links and displays the text from other markup.

Set `VITE_MAP_BASEMAP=boundaries` for a build with zero tile requests. Specifying just one provider override also leaves the boundary view active and shows a configuration message. If street tiles fail or the browser lacks WebGL support, the ward geometry and forecasts remain usable. The map offers a retry or a switch to ward boundaries. Visitors can also turn the street map on or off under Layers.

## Publishing the demo (checklist)

No hosted URL is recorded in this repository: add one only after the smoke check below passes.

1. Render: create a Blueprint from `render.yaml`. Leave `OPENAI_API_KEY` unset; explanations use the built-in templates. Note the service URL.
2. Vercel: project root `frontend/fire_website`, env `VITE_BACKEND_URL` = the Render URL, then deploy. Note the frontend URL.
3. Render: set `CORS_ORIGINS` to the exact frontend origin and redeploy the API.
4. Run the smoke check (below). Open the frontend in a private window, switch Mock and Model, click a ward and press Explain.
5. Only then add the URL to the README "Live demo" section and the repository homepage field (repository Settings, or `gh repo edit --homepage <url>`).

The free Render tier sleeps when idle, so the first request can take about a minute.

## Read-only smoke check

```bash
python scripts/smoke_check.py --api https://<api-host> --frontend https://<frontend-host>
```

The check uses GET and OPTIONS requests and needs no credentials. It verifies API liveness and model readiness, the same 23 correctly labelled wards in Model and Mock, and a working ward explanation. With `--frontend`, it checks the app shell, CSP and nosniff on both the root page and a cold ward link, plus CORS for that origin. To check the headers locally, serve the production build with the same policy builder used by `vercel.mjs`. Vite's regular development server does not serve the Vercel response headers. The script exits non-zero on failure. The explanation request uses the built-in template when live explanations are disabled. With live explanations disabled, add `--require-forecast-release` to verify that the selected ward's point forecast and release agree across the map data, ward detail and built-in explanation. The check also verifies that the release has paired null interval bounds.

## Liveness and model-data readiness

- `GET /api/health` is liveness only (the process is up). It is the Render health check, so missing data does not restart-loop the service.
- `GET /api/ready` validates the committed model data and returns 200 with `mode: "model"`, or 503 with `mode: "degraded"` and a `problems` list when an artefact is missing or malformed, including the ward boundaries, premises, DataZone scores and DataZone-to-ward lookup. The checks run once at startup (restart to refresh), so polling these endpoints is cheap. Problems name the file and fault kind only; parser detail is in the server log. `GET /api/status` also reports `data_mode`.
- Set `FIRE_SIGHT_MOCK_MODE=1` to run the demo deliberately on sample data: `/api/ready` then returns 200 with `mode: "mock"` (problems, if any, are still listed), so it is distinguishable from a failed load. Model data is not served in this mode even when valid model files are installed: `/api/status` reports `model_loaded: false` and `data_mode: "mock"`, every model request (`?source=model`, ward DataZones, `/api/zones*`, DataZone explanations) returns the structured `model_unavailable` 503, and the frontend opens in Sample and moves shared Model links to Sample.
