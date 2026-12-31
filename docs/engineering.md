# Engineering policy

## Branches
- `main`: releases only. Changed only by the owner merging a pull request. CI (`.github/workflows/ci.yml`) runs on every pull request and on pushes to `main`.
- `dev`: integration. `devteam merge` lands a task here through a pull request, after it passed together with the newest `dev`.
- `task/<issue>-<slug>`: one branch per task, created from `dev`, one implementer each.
- Dependabot opens dependency PRs directly against `main`; the owner reviews and merges those.

## Definition of done
A task is done when all of these hold:
1. Every acceptance criterion is met and has a test that proves it.
2. The full test suite passes on the task branch and again on `dev` after the merge.
3. A verifier that did not build it ran the app and recorded a pass. High-risk work also has a second review and the owner's approval.
4. Docs are updated where behaviour, commands or architecture changed (`README.md`, `backend/README.md`, `docs/DEPLOY.md`, `docs/PIPELINE.md`).
5. The linked issue is updated (checklist ticked or comment with the evidence).
6. UI changes: before/after screenshots at 1440x900 and 390x844 in light and Night mode in the PR, as the existing PRs do.

## Testing (staged)
Python 3.13 is required. Use a venv (`uv venv -p 3.13 .venv`).
- During work: run only the tests for the area being changed, for example `python -m pytest -q backend/tests/test_api.py` or `cd frontend/fire_website && npx vitest run src/components/City3D/CityView.test.jsx`.
- Before review: run the full suite once: `ruff check && python backend/data_contract.py && python -m pytest -q && (cd frontend/fire_website && npm run lint && npm test && npm run build)`.
- Data or pipeline changes also run the Windows-sensitive subset CI runs: `python -m pytest -q backend/tests/test_pipeline_reproducibility.py backend/tests/test_ward_pipeline.py backend/tests/test_data_contract.py`.
- A fix to a failing stage reruns that stage, not everything.
- New behaviour gets a test; a bug fix gets a regression test that failed before the fix.
- Baseline on 2026-12-15 (commit 3215dd4): 352 pytest tests pass in about 10 s; 176 Vitest tests in 23 files pass in about 2 s.

## Code standards
Conventions found in the repo:
- **Python (backend, pipeline):** 4-space indent, type hints on public functions, `snake_case`, module-level `UPPER_CASE` constants for paths and limits, `logging` via module `logger`. Lint with `ruff check` from the repository root (config in `ruff.toml`, run in CI); no formatter is configured, so match the surrounding style. Prefer the standard library in the backend runtime (pandas and numpy are pipeline-only since PR #125).
- **Backend layout:** `backend/main.py` holds routes (one `APIRouter`) and `create_app()`; loading lives in `loaders.py`, CSV parsing in `model_csv.py`, release checks in `data_contract.py`, headers in `response_headers.py`, ward aggregation in `ward_aggregation.py`. Tests in `backend/tests/test_*.py`, using `TestClient` and the env pins in `conftest.py`.
- **Pipeline:** each step is a standalone script in `data-pipeline/` with SHA-256 pinned inputs, written atomically with LF endings through `pipeline_io.py`. Outputs are committed and recorded in `data-pipeline/output/manifest.json`.
- **Frontend:** React 19 function components and hooks, PascalCase `.jsx` per component with a co-located `.css` and `.test.jsx`, helpers as camelCase `.js`. Folders by feature (`components/City3D/flood`, `components/glass`). App state in URL query params (`useCityLocation.js`), API access through `useApiResource.js`. ESLint flat config (`eslint.config.js`, run with `npm run lint`) covers `.js`, `.jsx` and `.mjs`, with Node globals for the root config files and `scripts/`; no Prettier. Tests use Vitest, jsdom and Testing Library.
- **Copy and docs:** British English in UI text, plain descriptive commit and PR titles ("Make X do Y"), dates as YYYY-MM-DD, no em dashes.

## Security
- No secrets in the repo. Use environment variables and keep `backend/.env.example` and `frontend/fire_website/.env.example` current. `VITE_*` values are public by design.
- Validate all external input (query params, ward and zone IDs, external event feeds, downloaded archives).
- The API is read-only and unauthenticated by design (GET only, CORS allow-list). Any new write or admin route needs an ADR. The one address that takes data is `/api/smoothness` on Vercel ([ADR-015](decisions/ADR-015-smoothness-reports.md)).
- Live LLM explanations stay opt-in (`EXPLAIN_LIVE_ENABLED`) with per-client, concurrency and daily limits. Never log keys or prompts.
- New dependencies need a reason in the PR and, if runtime, an ADR. CI audits Python (`pip-audit`) and npm dependencies: production (`npm audit --omit=dev --audit-level=high`) and the full lockfile including development tools (`scripts/npm-audit-summary.mjs`, results in the job summary). High and critical findings in either scope fail CI.
- This repository is public: exploitable findings go to the owner privately, never in issues.

## Review
- The reviewer checks correctness, security, tests, conventions and docs, in that order.
- Two rejections of the same task escalate it (stronger model or split), per the lead playbook.

## Decisions
Architecture decisions are recorded as ADRs in `docs/decisions/` and reviewed by the senior advisor.
