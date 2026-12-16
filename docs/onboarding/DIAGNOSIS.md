# Diagnosis: Fire Sight

_Date: 2026-12-15. Commit: 7ae320f. Reviewed by the senior advisor: yes (2026-12-15, approve with changes; corrections applied)._

## Summary
Fire Sight is in good shape for a hackathon-born project: a small read-only FastAPI service over hash-pinned, reproducible data releases, a well-tested React map frontend, and a CI pipeline that audits dependencies and validates the data contract on Linux and Windows. Both test suites pass (352 Python, 176 frontend). There are no committed secrets and nothing exploitable was found. The biggest risk is release consistency: readiness, status and the data endpoints can disagree about which data is valid or which mode is active (#142, #143, #145), which matters because the product's value is trustworthy numbers. The most valuable next steps are to close those consistency gaps, fix the misleading baseline drivers (#141), and clear the dependency-update backlog (18 open Dependabot PRs; a full `npm audit` reports 1 critical and 8 high, all in dev tooling, and 8 of those 9 packages already have an open update PR). No live deployment is recorded, so the hosting setup is documented but unverified.

## Scorecard
| Area | Rating (good / ok / weak / missing) | One-line reason |
|---|---|---|
| Runs locally from the README | ok | Commands are correct, but the README does not state that Python 3.13 is required; 3.9 fails to install the pins. |
| Tests and coverage | good | 352 pytest and 176 Vitest tests pass in about 12 s total; no coverage measurement; Playwright layout check is manual. |
| Code structure | ok | Clear module split, but `backend/main.py` is 1481 lines and `App.jsx`, `WardExplorer.jsx` and the CSS files are large. |
| Error handling | good | Startup faults become readiness problems, structured 503s, frontend retry and cold-start states everywhere. |
| Security | good | GET-only API, CORS allow-list, CSP and security headers, bounded opt-in LLM, no secrets; CI installs with `npm ci --ignore-scripts` and a read-only token. Critical dev advisory is `cross-spawn` (PR #103 open). Rate limits per process only. |
| Dependencies | ok | All Python pins exact; CI audits Python and production npm; 18 Dependabot PRs open, dev tooling has a critical advisory. |
| Documentation | good | Thorough README, DEPLOY, PIPELINE and evaluation docs; minor drift in `backend/README.md` and `controls.md`. |
| CI / automation | ok | SHA-pinned actions, audits, Windows data check; no Python lint, `.mjs` files not linted, Playwright check not in CI. |
| Deployment | weak (unverified) | `render.yaml`, Vercel config and a smoke check exist, but no live deployment is recorded, so the CSP from `vercel.mjs` and the Render setup are unproven; live explanations blocked on #91. |

## Baseline
- Install: Python worked with Python 3.13.18 (uv) and `pip install -r requirements.txt`; it **failed on the system Python 3.9.6** (`fastapi==0.165.2` not available for 3.9, and `str | None` annotations). Frontend `npm ci --ignore-scripts` worked on Node 26.13 with an `EBADENGINE` warning (package wants 22.x).
- Data contract: `python backend/data_contract.py` printed `model data contract OK`.
- Tests: `python -m pytest -q` gave **352 passed, 0 failed** (10.3 s). `npm test` gave **176 passed in 23 files** (1.6 s).
- Lint: `npm run lint` passed with no output. No Python linter configured.
- Build: `npm run build` passed; warning that `loadVectorBasemap` chunk is 1,078 kB (297 kB gzip), lazily loaded.
- Audit: full `npm audit` (dev included) reports 12 vulnerabilities: 1 critical, 8 high, 2 moderate, 1 low. CI only runs `npm audit --omit=dev`, which passes.

## Findings
Ordered by severity. Each has evidence (file:line or command output).

### High
None.

### Medium
1. **Release and mode consistency across endpoints.** Readiness can fail while status and model endpoints still serve (#142); sample mode is not honoured by status and the initial view (#145); cached ward GeoJSON can be shown under a newer release's year (#143). The frontend falls back to mock data labelled Sample when the model is not loaded (`frontend/fire_website/src/App.jsx` source derivation), while backend errors state it never substitutes sample data (`src/apiError.js`). Already tracked by #142, #143, #145.
2. **Dependency update backlog.** 18 Dependabot PRs open (oldest #31, #32 for Actions; #37 to #45 for npm; #100 to #106, #130). A full `npm audit` reports 1 critical (`cross-spawn`) and 8 high (`brace-expansion`, `browserslist`, `js-yaml`, `nanoid`, `postcss`, `source-map-js`, `vite`, `zod`) in dev dependencies; all but `zod` have an open Dependabot PR. Dependabot already groups minor and patch updates (`.github/dependabot.yml:14-31`), so many single PRs are probably superseded. CI does not audit dev dependencies (#136).
3. **Live explanations cannot be rate-limited per client on Render.** `FORWARDED_ALLOW_IPS` unset (`render.yaml:7`, TODO #91); the code refuses live mode on Render until it is set. Limits are per process (`backend/main.py:992-1025`), so more workers would multiply the daily budget. Tracked by #91 (proxy part still open after PR #107).
4. **Forecast model promotion has no written rule.** The released recency-weighted trend has the best city-level MAE on the best-fit series; the pooled Poisson candidate has about 26% lower ward MAE. The pooled model is not promoted because the interval coverage gate failed at lead 1 (over-coverage) and leads 2 and 3 cannot be evaluated until FY2026/27 and FY2028/29 data exist (`docs/CANDIDATE_FORECAST_EVALUATION.md:3,89-95`); the incumbent fails the same gate. Its city-bias pass relies on gate version 2, adopted after version 1 failed (`evaluate_candidate_forecasts.py:22-26`). On the older direct series the three-year mean beat the trend (`docs/FORECAST_EVALUATION.md:17-27`). Disclosed honestly; separate point-forecast and interval promotion rules should be written before FY2026/27 data is published (ADR-006).
5. **Baseline score drivers overstate causes.** Zero contributions are labelled High; one label appears in 706 of 746 DataZones and feeds the ward explanation (#141).
6. **No Python lint or format, and gaps in frontend lint.** No ruff, black or flake8 config; CI runs only pytest (`.github/workflows/ci.yml:38-39`). ESLint only matches `**/*.{js,jsx}` (`frontend/fire_website/eslint.config.js:10`), so `csp-config.mjs`, `vercel.mjs` and `src/mapTileSubdomains.mjs`, which build the security headers, are not linted.
7. **The 375 px touch and recovery check is manual.** `frontend/fire_website/scripts/check-explorer-controls.mjs:9` imports Playwright, which is not a dependency, and no script or CI job runs it, although #138 relies on it staying green.

### Low
- `backend/main.py` is 1481 lines mixing routes, explanation templates, rate limiting, import-time data globals and the OpenAI client; tests rebind those globals with monkeypatch, so splitting the module also means moving monkeypatch targets; `App.jsx` (338 lines) and `WardExplorer.jsx` (482) are large; `Map.css` and `WardExplorer.css` exceed 1000 lines each.
- Pipeline input hardening (#127): workbook sheets are read after the workbook is closed (`data-pipeline/audit_housing_exposure.py:338`), a real bug. The ZIP-bomb concern is low: the ZIP path is the opt-in `--boundaries` flag whose output `run_model.py` does not use, and a local test with a forged 10-byte `file_size` on a 5 MB member made CPython raise `BadZipFile` (CRC mismatch) instead of expanding. Optional boundary and legacy CSV downloads are not hash-pinned (`download_datasets.py:143,184`).
- `filter_premises` calls `.lower()` on `focus` and `risk_band` without the loader validating them (`backend/main.py:613,623`, `backend/loaders.py:122-125`); a null in the committed fixture would return 500. Fold into #144. (Duplicate `zoneid` rows are already reported by `data_contract.py:351` at startup and in CI.)
- Python dependencies are pinned directly but not locked: transitive dependencies, including `uvicorn[standard]` extras, resolve independently on Render (#133, rescoped).
- Doc drift: `backend/README.md` configuration omits `FORWARDED_ALLOW_IPS`, `FIRE_SIGHT_MOCK_MODE`, `FIRE_SIGHT_ENABLE_API_DOCS` and the `EXPLAIN_*` limits, and presents `/docs` without saying it is off in production; `docs/explorer-layout/controls.md:7` names an outdated basemap style; root README does not state Python 3.13 or list all CI checks.
- Pipeline edge cases: uncaught `ValueError` from the ward step (`data-pipeline/run_model.py:203`), no zero guard on `mean_observed` (`evaluate_candidate_forecasts.py:198`), stale `notebook.ipynb` and legacy columns (tracked in #82).
- No coverage measurement in either stack; 15 frontend modules have no direct test file.
- CSP allows `style-src 'unsafe-inline'` (`frontend/fire_website/csp-config.mjs`), likely needed by Leaflet.

## Strengths
- Reproducible, hash-pinned data releases with a data contract checked in CI on Linux and Windows.
- Startup never crashes on bad data; readiness reports problems precisely.
- Broad, fast tests (352 + 176) including pipeline byte-for-byte reproducibility and API hardening.
- Security basics done well: GET-only API, CORS allow-list, CSP and HSTS, docs hidden in production, SHA-pinned Actions, bounded opt-in LLM with fallback and no XSS sinks.
- Honest evaluation docs that report where the released model is weaker.
- Strong accessibility and UX work tracked in detail (#63 to #66, #86, #87, #137 to #140).

## Recommended roadmap
1. Make readiness, status, sample mode and the frontend agree on what data is served (#142, #145, then #143). Trustworthy numbers are the product.
2. Clear the Dependabot backlog and add dev-dependency auditing (#136), so CI reflects real risk.
3. Fix the misleading driver labels (#141) and remove the legacy zone columns (#82) in one data release, since both change manifest hashes. Fix the closed-workbook read (#127).
4. Add Python linting and lint the `.mjs` security config; run the Playwright layout check in CI.
5. Split `backend/main.py` (explanations and rate limiting into their own module) after #142 and #145 merge, and before more explain work (#91, #134). Do not run it in parallel with them.
6. Write separate point-forecast and interval promotion rules for the pooled ward model before FY2026/27 data is published.
7. Continue the UX and accessibility issues in their existing order (#137 to #140, then #63 to #66, #86, #87).

## Open questions for the owner
- Is there a live deployment (Render and Vercel)? The README says no live demo is published. If there is one, has `scripts/smoke_check.py --frontend` been run against it, confirming that Vercel applies `vercel.mjs`?
- Do you want live LLM explanations enabled in production at all, or should the template stay the only path (this decides the priority of #91 and #134)?
- Is the pooled Poisson model intended to replace the weighted trend at the next release?
- Which open UX issues from the 2026-12-05 design review are still wanted after the full-bleed explorer (#120) shipped? #64, #66 and #87 overlap with work already merged.
- Should the Dependabot PRs be merged one by one, or replaced by one grouped update?
