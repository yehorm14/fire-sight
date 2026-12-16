# ADR-001: Serve precomputed, committed data from a read-only API

- **Status:** accepted
- **Date:** 2026-12-15
- **Advisor review:** Approve with changes (2026-12-15)

## Context
Recorded during onboarding. The FastAPI backend (`backend/main.py`) has no database. At startup it loads the committed DataZone scores (`data-pipeline/output/glasgowzones.csv`), the ward forecast release (`data-pipeline/output/glasgow_ward_forecasts.csv`), the ward boundaries and sample premises (`backend/data/`), and checks them against `manifest.json` and `ward_forecast_release.json`. Loading is split: ward geometry, premises, DataZones and the ward lookup load at import into `main.py` module globals (`backend/main.py:87-100`), while the ward forecast release loads in the FastAPI lifespan (`main.py:1448-1460`). All 15 routes are GET. Faults found at startup become readiness problems (`/api/ready` returns 503) instead of crashes (PR #109). The data changes only when the pipeline is rerun and a new release is committed, a few times a year at most.

## Decision
The API serves precomputed, hash-pinned files loaded once per process. It never computes forecasts at request time and has no write routes or database.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Committed files loaded at startup (chosen) | Zero infrastructure, reproducible, every release is reviewable in git, fits Render free tier | Data refresh needs a commit and redeploy; memory holds all data; not suited to frequently changing data |
| Database (Postgres) | Live updates, querying | Hosting cost, migrations, provenance harder to review |
| Compute forecasts per request | Always fresh | Slow, needs pandas at runtime, results not pinned |

## Consequences
Easier: provenance, testing (fixtures equal production data), cheap hosting. Harder: any live or user-generated data needs a new ADR. Release consistency across endpoints must be enforced in code (open issues #142, #143, #145): today `/api/zones*` only checks that zones are non-empty (`main.py:1408-1411`), not that they passed verification. The import-time globals mean `create_app()` cannot inject zone data, which limits test isolation and shapes the fix for #142.

## Advisor notes
Approve with changes (applied): record the import-time versus lifespan split and that zone routes are not gated on verification. Risk: #142 needs one release identity covering both load paths.
