# Fire Sight

A map of fire risk and fire cover in the UK, for fire and rescue staff and for anyone curious. The goal: for any place in the UK, it shows where fires are likely, what is there, and how fire cover reaches it, from open data, and it shows how well each claim has held up ([ADR-017](docs/decisions/ADR-017-one-goal-three-questions.md)). Built as a React/MapLibre map over precomputed static files, a Python data pipeline, and a small read-only FastAPI API.

## Read first
- `PROGRESS.md`: where things stand and what is next. Read before doing anything.
- `docs/map.md`: what exists and where. Look here before writing anything new.
- `docs/features.md`: how to run the app and see each feature work.
- `docs/diagrams/`: what happens at runtime.
- `docs/architecture.md`: stack, configuration and known limits.
- `docs/engineering.md`: branch rules, testing, definition of done, security.
- `docs/decisions/`: architecture decision records (ADRs). Do not contradict an accepted ADR without a new one.
- `docs/PIPELINE.md`, `docs/DEPLOY.md`: data pipeline and deployment details.

## Commands
Python 3.13 is required (CI and Render use 3.13; 3.9 cannot install the pins). With uv: `uv venv -p 3.13 .venv && . .venv/bin/activate`.
- Install: `python -m pip install -r requirements.txt` (backend + pipeline + test pins) and `cd frontend/fire_website && npm ci --ignore-scripts`
- Run locally: `python -m uvicorn main:app --app-dir backend --reload --port 8000` and, in `frontend/fire_website`, `cp .env.example .env.local && npm run dev`
- Test (full suite): `ruff check && python backend/data_contract.py && python -m pytest -q && (cd frontend/fire_website && npm run lint && npm test && npm run build)`
- Test (one area): `python -m pytest -q backend/tests/test_api.py` or `cd frontend/fire_website && npx vitest run src/components/City3D`
- Lint: `ruff check` from the repository root (Python in `backend/`, `data-pipeline/`, `scripts/`; config in `ruff.toml`) and `cd frontend/fire_website && npm run lint` (ESLint, `.js`, `.jsx` and `.mjs`). No formatter is configured.
- Everything that must pass before a merge: `devteam check` (settings in `.claude/dev-team.json`)

## Rules
- Never commit to or push `main` or `dev`. Work on `task/*` branches from `dev`, made with `devteam task new`.
- Test in stages: run the tests for what you changed first, the full suite once before review.
- No secrets in code, logs or commits. Config comes from environment variables (see `backend/.env.example`, `frontend/fire_website/.env.example`, `docs/DEPLOY.md`).
- Released data in `data-pipeline/output/` and `backend/data/` is hash-pinned by `manifest.json` and the release JSON. Never edit it by hand; regenerate it with the pipeline and refresh the manifest (`python backend/data_contract.py --write-manifest`).
- Keep changes scoped to the task. Note other problems as follow-ups instead of fixing them on the side.
- A feature belongs only if it passes the test in ADR-017: it answers one of the three questions (where are fires likely, what is there, who comes and how fast); it is recorded data or a model with a tested error, and anything else looks like scenery; it works where the reader is or says that it does not; a reader can learn from it or act on it.
- UI work follows the accessibility and visual rules in the open design issues (#63, #65, #87): WCAG 2.2 AA, 44x44 primary touch targets, no decorative gradients or AI-styled accents.
- Dates as YYYY-MM-DD. No em dashes in docs.

## Workflow
This repo uses the dev-team plugin: `/dev-team:start-lead` to begin a session, `/dev-team:sprint` to work through the plan, `/dev-team:handoff` to end it. A builder works on `task/*`, a verifier runs the result, and the integrator merges it into `dev` through a pull request once it is tested with the newest `dev`. High-risk work waits for the owner to type `/dev-team:approve <task>`.
