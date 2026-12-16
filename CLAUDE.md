# Fire Sight

Glasgow dwelling-fire risk dashboard: a FastAPI API serving precomputed DataZone vulnerability scores and ward-level annual fire forecasts, and a React/Leaflet map explorer for planners.

## Read first
- `PROGRESS.md`: where things stand and what is next. Read before doing anything.
- `docs/architecture.md`: modules, data flow, where things live.
- `docs/engineering.md`: branch rules, testing, definition of done, security.
- `docs/decisions/`: architecture decision records (ADRs). Do not contradict an accepted ADR without a new one.
- `docs/PIPELINE.md`, `docs/DEPLOY.md`: data pipeline and deployment details.

## Commands
Python 3.13 is required (CI and Render use 3.13; 3.9 cannot install the pins). With uv: `uv venv -p 3.13 .venv && . .venv/bin/activate`.
- Install: `python -m pip install -r requirements.txt` (backend + pipeline + test pins) and `cd frontend/fire_website && npm ci --ignore-scripts`
- Run locally: `python -m uvicorn main:app --app-dir backend --reload --port 8000` and, in `frontend/fire_website`, `cp .env.example .env.local && npm run dev`
- Test (full suite): `ruff check && python backend/data_contract.py && python -m pytest -q && (cd frontend/fire_website && npm run lint && npm test && npm run build)`
- Test (one area): `python -m pytest -q backend/tests/test_api.py` or `cd frontend/fire_website && npx vitest run src/components/Map`
- Lint: `ruff check` from the repository root (Python in `backend/`, `data-pipeline/`, `scripts/`; config in `ruff.toml`) and `cd frontend/fire_website && npm run lint` (ESLint, `.js`, `.jsx` and `.mjs`). No formatter is configured.

## Rules
- Never commit to or push `main`. Work on `task/<issue>-<slug>` branches from `dev`.
- Test in stages: run the tests for what you changed first, the full suite once before review.
- No secrets in code, logs or commits. Config comes from environment variables (see `backend/.env.example`, `frontend/fire_website/.env.example`, `docs/DEPLOY.md`).
- Released data in `data-pipeline/output/` and `backend/data/` is hash-pinned by `manifest.json` and the release JSON. Never edit it by hand; regenerate it with the pipeline and refresh the manifest (`python backend/data_contract.py --write-manifest`).
- Keep changes scoped to the task. Note other problems as follow-ups instead of fixing them on the side.
- UI work follows the accessibility and visual rules in the open design issues (#63, #65, #87): WCAG 2.2 AA, 44x44 primary touch targets, no decorative gradients or AI-styled accents.
- Dates as YYYY-MM-DD. No em dashes in docs.

## Workflow
This repo uses the dev-team plugin: `/dev-team:start-lead` to begin a session, `/dev-team:sprint` to work through the plan, `/dev-team:handoff` to end it.
