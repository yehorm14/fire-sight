# Issue triage: Fire Sight

_Date: 2026-12-15. Ranked by the senior advisor on 2026-12-15._

Recommendations only. No issue was closed, edited or commented on during onboarding.

## Existing open issues
| # | Title | Verdict (keep / duplicate of # / stale / done) | Note |
|---|---|---|---|
| 145 | Honour deliberate sample mode in status, startup view and model requests | keep | Consistency bug; pairs with #142. Frontend also falls back to Sample silently when the model is not loaded (`App.jsx`). |
| 144 | Correct sample premises assigned to the wrong Glasgow ward | keep | Small fixture fix. Extend with loader validation of premises fields: `filter_premises` calls `.lower()` on unvalidated `focus` and `risk_band` (`backend/main.py:613,623`), so a null would return 500. |
| 143 | Keep the map, ward forecast and explanation on the same data release | keep | Depends on the release identity from #142. |
| 142 | Gate model API responses on the validity of their released data | keep | Top correctness item; readiness and served data disagree. |
| 141 | Report measured baseline score contributions in ward evidence and explanations | keep | Needs a pipeline rerun and new release. |
| 140 | Reveal the year comparison result when the ward comparison opens | keep | Small UX follow-up to #66. |
| 139 | Add a keyboard shortcut past the overview ward polygons to the ranking | keep | Small a11y follow-up to #65. |
| 138 | Keep Explorer tabs and the forecast summary usable on compact screens | keep | Relies on the manual Playwright check; do after N3. |
| 137 | Carry the selected overview forecast year and map measure into the Explorer | keep | Clear bug with a reproduction. |
| 136 | Include frontend development dependencies in the CI audit | keep | Full audit today: 1 critical, 8 high in dev deps. Pairs with N1. |
| 135 | Bound the external event feed response and marker counts | keep | Only matters when `VITE_EVENTS_API_URL` is set. |
| 134 | Manage the live explanation provider client lifecycle | keep | Do after N4 (explain module split). Low urgency while live mode is off. |
| 133 | Audit and deploy the same hash-locked Python runtime dependencies | keep (rescope) | The root `requirements.txt` includes `backend/requirements.txt`, so CI audits the same direct pins. The real gap is transitive dependencies (no lock or hashes; `uvicorn[standard]` extras resolve at Render build time). Rescope the body to that. |
| 127 | Fix ZIP bomb bypass, redirect/checksum gaps, and closed-workbook reads in data pipeline | keep (downgrade to low) | The closed-workbook read (`audit_housing_exposure.py:338`) is a real bug; fix it first. The ZIP-bomb item is doubtful: the path is the opt-in `--boundaries` flag, and a local test with a forged 10-byte `file_size` on a 5 MB member made CPython raise `BadZipFile` instead of expanding. Extend with two edge cases found in onboarding: uncaught `ValueError` from the ward step (`run_model.py:203`) and no zero guard on `mean_observed` (`evaluate_candidate_forecasts.py:198`). |
| 91 | Make the live-explanation rate limit per real client on Render and log provider failures | keep (partly done) | PR #107 shipped logging and budget handling; PR #132 says Render proxy discovery remains. Retitle to the remaining proxy CIDR work. Needs a deploy and a decision on live mode, so it is owner-blocked. |
| 87 | Eliminate AI-slop UI patterns and unify Fire Sight around a civic cartographic design system | keep (partly done) | Crimson header gone (PR #119). Still present: indigo night-mode accents (`TopRiskAreas.css:135-137`, dead file), marker bounce (`Map.css:486`), no shared `tokens.css`, no design guardrails doc. Trim the body to what remains. |
| 86 | Improve map measure discoverability, overlay feedback, popup UX, and mobile map height | keep (partly done) | `en-GB` dates and premises retry are done; layout moved to #120. Remaining: measure switch near the year, active overlay badge, touch target sizes, legend units. Trim to what remains. |
| 82 | Clean up dead CSS, legacy zone forecast fields, docs, and backend runtime deps | keep (partly done) | pandas left the backend runtime (PR #125). Still present: `TopRiskAreas.jsx` only imported by its test, `LEGACY_FORECAST_COLUMNS` (`run_model.py:56`), five SHA-256 helpers, stale notebook. Split into three: dead frontend files and CSS; pipeline SHA-256 helper dedupe and `pytest.ini` pythonpath; legacy zone columns (ship in the same release as #141). |
| 66 | Give ward comparison a recognisable Glasgow identity and a readable year-to-year change | keep (partly done) | Compare years shipped (PR #81). Remaining items are a first-time-reader study and type scale. Close once #140 lands; the remainder is a user study. |
| 65 | Make the complete ward forecast journey usable without seeing or moving the map | keep (partly done) | Skip link and keyboard journey shipped (PRs #77, #114, #122). Split: `eslint-plugin-jsx-a11y` is codeable now; device screen reader walkthroughs are owner tasks. |
| 64 | Add a reversible one-hand mode to the mobile ward explorer | keep (low priority) | Nothing built yet. Depends on the bottom sheet from #120. Park until the owner confirms it is still wanted; otherwise close. |
| 63 | Verify the fire-risk scale for colour-vision differences on both map themes | keep (partly done) | Patterns (`WardPatterns.jsx`) and the dark basemap shipped (PRs #83, #115, #124). Remaining: recorded colour-vision and contrast checks after the band change. |

No duplicates or fully done issues were found. Several issues from the 2026-12-05 design review are partly done and would be easier to work if trimmed to their remaining items.

## Proposed new issues (created 2026-12-15)
| Issue | Title | Labels | Impact | Effort | Model | Duplicates checked |
|---|---|---|---|---|---|---|
| #146 | N1 Clear the open Dependabot backlog | dev-team, type:security | medium | S | sonnet | #136 covers audit scope only and says upgrades stay in their PRs; this works those PRs |
| #147 | N2 Lint Python in CI and lint the frontend .mjs config | dev-team, type:tech-debt | medium | S | haiku | none; #65 asks for jsx-a11y separately |
| #148 | N3 Run the explorer controls Playwright check in CI | dev-team, type:test | medium | M | sonnet | #138 relies on it; no issue covers running it |
| #149 | N4 Move explanations and rate limiting out of backend/main.py | dev-team, type:tech-debt | medium | M | sonnet | #134 and #91 change this code; do first, after #142 and #145 |
| #150 | N5 Write promotion rules for the pooled ward forecast | dev-team, type:docs | medium | S | opus | none; ADR-006 and `CANDIDATE_FORECAST_EVALUATION.md` call for it |
| #151 | N6 State Python 3.13 and complete the configuration docs | dev-team, type:docs | low | S | haiku | excludes #82 item 3 and #91 README line |

Dropped after advisor review:
- **Validate premises and DataZone rows when loading:** duplicate `zoneid` is already reported by `data_contract.py:351`; the premises field validation is folded into #144.
- **Log errors caught by the frontend error boundary:** React 19 already logs errors caught by a boundary to the console.
- **Report test coverage:** a report with no threshold changes no decision.

## Ranked backlog (senior advisor, 2026-12-15)
| Rank | Item | Impact | Effort | Model | Reason |
|---|---|---|---|---|---|
| 1 | #142 Gate model responses on released data validity | high | M | opus | Readiness and served data disagree; define one release identity and gate the zone routes too. |
| 2 | #145 Honour sample mode | high | M | sonnet | Same code path as #142. |
| 3 | #143 Same data release across map, forecast, explanation | medium | M | sonnet | Needs the release identity from #142. |
| 4 | #141 Measured baseline contributions | high | M | opus | Misleading High drivers in 706 of 746 zones; needs a new release (ship with #82 legacy columns). |
| 5 | #146 (N1) Clear the Dependabot backlog | medium | S | sonnet | Close superseded PRs, land the majors, clear the dev advisories. |
| 6 | #136 Audit frontend dev dependencies | medium | S | haiku | Flip the CI audit once N1 is green. |
| 7 | #133 Hash-locked Python runtime deps | medium | S | sonnet | Rescoped to transitive dependencies on Render. |
| 8 | #137 Carry overview year and measure into Explorer | medium | S | sonnet | User-visible state bug with a reproduction. |
| 9 | #144 Sample premises ward fix | low | S | haiku | Fixture fix plus premises field validation. |
| 10 | #147 (N2) Python and .mjs lint | medium | S | haiku | Add before the refactor. |
| 11 | #149 (N4) Split explanations out of main.py | medium | M | sonnet | After #142 and #145 merge; budget for monkeypatch targets. |
| 12 | #148 (N3) Playwright controls check in CI | medium | M | sonnet | Makes the #138 check enforceable. |
| 13 | #138 Compact-screen Explorer | medium | M | sonnet | After N3. |
| 14 | #150 (N5) Pooled model promotion rules | medium | S | opus | Separate point and interval rules; due before FY2026/27 data. |
| 15 | #127 Pipeline hardening | low | S | sonnet | Fix the workbook read first. |
| 16 | #91 Render proxy CIDR | medium | S | sonnet | Owner-blocked: needs a deploy and a live-mode decision. |
| 17 | #134 Provider client lifecycle | low | S | sonnet | After N4; same owner decision. |
| 18 | #135 Bound the event feed | low | S | haiku | Only matters when the feed is configured. |
| 19 | #139 Keyboard shortcut to ranking | low | S | haiku | Small accessibility shortcut. |
| 20 | #140 Reveal year comparison | low | S | haiku | Small UX follow-up. |
| 21 | #65 Keyboard and screen reader journey | medium | S | haiku | Split: jsx-a11y lint now; device walkthroughs to the owner. |
| 22 | #63 Colour-vision verification | low | S | sonnet | Recorded contrast checks only. |
| 23 | #86 Map measure and overlay UX | medium | M | sonnet | Trim to its four remaining items. |
| 24 | #82 Cleanup | low | M | sonnet | Split in three. |
| 25 | #151 (N6) Python 3.13 and config docs | low | S | haiku | Add `.python-version` too. |
| 26 | #87 Design system | low | L | sonnet | Trim to tokens file and remaining accents. |
| 27 | #66 Ward comparison identity | low | S | none | Close once #140 lands. |
| 28 | #64 One-hand mode | low | L | none | Park pending owner confirmation. |

Sequencing: #142 then #145 then #143 run one after another (same code). N4 must not run in parallel with #142 or #145 (conflicts in `main.py`). #141 and the #82 legacy-column removal ship as one data release.

The advisor would re-rank if: a CPython test showed ZIP extraction exceeding the declared size (#127 back to medium); the owner decides to enable live explanations (#91, N4, #134 above rank 8); or a critical advisory proved reachable in build tooling (N1 to rank 1).

### Issue bodies
Each proposed issue, ready to paste.

#### N1 Clear the open Dependabot backlog
**What and why**
18 Dependabot PRs are open, the oldest from early December (#31, #32, #37 to #45, #100 to #106, #130). A full `npm audit` on 2026-12-15 reports 12 vulnerabilities in the frontend lockfile: 1 critical (`cross-spawn`), 8 high (`brace-expansion`, `browserslist`, `js-yaml`, `nanoid`, `postcss`, `source-map-js`, `vite`, `zod`), 2 moderate, 1 low, all in development dependencies that CI runs (lint, test, build). All but `zod` have an open Dependabot PR. Dependabot already groups minor and patch updates (`.github/dependabot.yml:14-31`), so many single PRs are probably superseded; the rest are major bumps (eslint 10, actions v7) that need checking.

**Acceptance criteria**
- [ ] Each open Dependabot PR is merged, closed as superseded, or left open with a comment explaining the blocker.
- [ ] Major bumps (eslint 10, `@eslint/js` 10, `actions/checkout` 7, `actions/setup-python` 7, `actions/setup-node` 7) pass CI before merge; Actions stay pinned by SHA.
- [ ] `npm audit` (including dev) reports no critical or high findings, or each remaining one is listed with its reason.
- [ ] Python pins updated by #130 pass `pip-audit`, the data contract and pytest on Linux and Windows.

**Evidence**
`gh pr list --state open`; `npm audit --audit-level=high` output in `DIAGNOSIS.md` Baseline.

**Suggested model:** sonnet

#### N2 (#147) Lint Python in CI and lint the frontend .mjs config
**What and why**
There is no Python linter or formatter anywhere (`.github/workflows/ci.yml:38-39` runs only the data contract and pytest). ESLint only matches `**/*.{js,jsx}` (`frontend/fire_website/eslint.config.js:10`), so `csp-config.mjs`, `vercel.mjs`, `src/mapTileSubdomains.mjs` and `scripts/check-explorer-controls.mjs` are never linted, although the first two build the production security headers.

**Acceptance criteria**
- [ ] `ruff` is pinned in the root `requirements.txt` with a config in `pyproject.toml` or `ruff.toml` covering `backend/`, `data-pipeline/` and `scripts/`, starting from a rule set the current code passes (or with fixes in the same PR, no behaviour changes).
- [ ] CI runs `ruff check` in the backend job.
- [ ] ESLint covers `**/*.{js,jsx,mjs}` with Node globals for config and scripts files; `npm run lint` passes.
- [ ] `CLAUDE.md` and `docs/engineering.md` list the new lint commands.

**Evidence**
`DIAGNOSIS.md` Medium 7.

**Suggested model:** haiku

#### N3 (#148) Run the explorer controls Playwright check in CI
**What and why**
`frontend/fire_website/scripts/check-explorer-controls.mjs` checks 44 px touch targets, focus and recovery at 375 px, and `docs/explorer-layout/controls.md` documents it. It imports Playwright (`:9`), which is not a dependency, and no package script or CI job runs it. #138 depends on this check staying green.

**Acceptance criteria**
- [ ] Playwright is a pinned dev dependency and the check runs with `npm run check:controls` against a production build served with the Vercel header policy.
- [ ] A CI job (or a step in the frontend job) installs Chromium and runs the check, using a mocked or local API.
- [ ] A failing touch-target or focus assertion fails CI.
- [ ] `docs/explorer-layout/controls.md` documents the new command.

**Evidence**
`DIAGNOSIS.md` Medium 8.

**Suggested model:** sonnet

#### N4 (#149) Move explanations and rate limiting out of backend/main.py
**What and why**
`backend/main.py` is 1481 lines and mixes routes, ward and zone explanation templates, AI context building, rate limiting and the OpenAI client. #91, #134 and #141 all change this code. Moving it first makes those changes smaller and easier to review.

**Acceptance criteria**
- [ ] Explanation templates and context building move to `backend/explanations.py`; rate limiting, cache and provider calls move to `backend/explain_provider.py` (names may differ).
- [ ] No behaviour change: routes, responses, headers and limits are identical. Tests rebind `main` module globals with monkeypatch (`backend/main.py:87-100`), so list every moved monkeypatch target in the PR; test assertions do not change.
- [ ] Starts only after #142 and #145 are merged, to avoid conflicts in `main.py`.
- [ ] `docs/architecture.md` modules table is updated.

**Evidence**
`wc -l backend/main.py` = 1481; `DIAGNOSIS.md` Low.

**Suggested model:** sonnet

#### N5 (#150) Write promotion rules for the pooled ward forecast
**What and why**
The pooled Poisson candidate has about 26% lower ward MAE than the released weighted trend. It is not promoted because the interval coverage gate failed at lead 1 (over-coverage) and leads 2 and 3 cannot be evaluated until FY2026/27 and FY2028/29 data exist (`docs/CANDIDATE_FORECAST_EVALUATION.md:3,89-95`). Its city-bias pass relies on gate version 2, adopted after version 1 failed (`data-pipeline/evaluate_candidate_forecasts.py:22-26`). Writing the rules now, before the data exists, keeps the next release decision honest (ADR-006).

**Acceptance criteria**
- [ ] A short section in `docs/CANDIDATE_FORECAST_EVALUATION.md` (or an ADR superseding ADR-006) states, dated before FY2026/27 data is published, two separate rules: one for promoting pooled point forecasts and one for publishing intervals, with exact metrics and thresholds.
- [ ] The rules do not hinge on a single target year, and say what happens for lead 3 before FY2028/29.
- [ ] The evaluator can run that rule as a separate, versioned gate without changing the existing gates.
- [ ] A test covers the new gate on fixture data.

**Evidence**
`DIAGNOSIS.md` Medium 5.

**Suggested model:** opus

#### N6 (#151) State Python 3.13 and complete the configuration docs
**What and why**
The README does not say Python 3.13 is needed; on Python 3.9 `pip install -r requirements.txt` fails (`fastapi==0.165.2`) and `backend/model_csv.py:12` fails to import. `backend/README.md` and `backend/.env.example` omit `FORWARDED_ALLOW_IPS`, `FIRE_SIGHT_MOCK_MODE`, `FIRE_SIGHT_ENABLE_API_DOCS` and the `EXPLAIN_*` limits, and present `/docs` without saying it is off in production. `docs/explorer-layout/controls.md:7` names an outdated basemap style. Out of scope: `/api/explain` response fields (#82) and the live-explanation README line (#91).

**Acceptance criteria**
- [ ] README and `backend/README.md` state Python 3.13 and show a venv setup; a `.python-version` file pins 3.13.
- [ ] `backend/README.md` configuration and `backend/.env.example` list every env var the backend reads, matching `docs/DEPLOY.md`.
- [ ] The `/docs` note says when it is available.
- [ ] `controls.md` names the OpenFreeMap styles actually used and the backend start command and `CORS_ORIGINS` value it needs.

**Evidence**
Baseline install failure in `DIAGNOSIS.md`; `DIAGNOSIS.md` Low (doc drift).

**Suggested model:** haiku
