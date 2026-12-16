# Progress

## Current state
- **As of:** 2026-12-16
- **Branch status:** `main` = last owner-approved release; `dev` = integration, 15 fixes ahead of `main` and waiting for the owner's release merge.
- **Health:** good; 446 Python and 211 frontend tests pass, ruff and ESLint clean, npm and pip audits clean.
- **Next up:** owner merges the `dev` to `main` release PR and checks the Render build (now hash-locked); owner confirms the #150 promotion thresholds before FY2026/27 data is published; owner records `DATAZONE_BOUNDARIES_SHA256` on the next pinned boundary download (#127). Remaining open issues are features, redesigns or refactors (#63 to #66, #82, #86, #87, #91, #134, #139, #140, #149).

## Session log (newest first)

### 2026-12-16: Fix sprint (sections 1 to 4 of the owner's fix list)
- **Done:** security #127 #133 #135 #136; bugs #137 #138 #141 #142 #143 #144 #145; checks and docs #147 #148 #150 #151. One PR per issue into `dev` (PRs 154 to 168), each independently reviewed. #146 was already cleared on 2026-12-15.
- **In progress:** none.
- **Blocked:** none.
- **Decisions:** #150 promotion rules are a proposal for the owner to confirm; #141 regenerated `glasgowzones.csv` from the committed inputs (only `drivers` changed, new `score_contributions`), owner may re-run from raw downloads to confirm.
- **Follow-ups noted in reviews:** smoke check compares Model and Sample, so it fails against a sample-only deployment; ward DataZone list cache is not bound to a release; ruff default rules beyond E4/E7/E9/F not yet adopted; tied 0.1-point contributions are listed in weight order.

### 2026-12-15: Onboarding
- **Done:** documentation created (`CLAUDE.md`, `docs/architecture.md`, `docs/engineering.md`, ADR-001 to ADR-006); diagnosis written; 22 open issues triaged; 6 new issues proposed (3 more dropped after advisor review); ADR-006 added.
- **In progress:** none.
- **Blocked:** none.
- **Decisions:** [ADR-001](docs/decisions/ADR-001-precomputed-data-read-only-api.md), [ADR-002](docs/decisions/ADR-002-hash-pinned-offline-pipeline.md), [ADR-003](docs/decisions/ADR-003-react-vite-leaflet-frontend.md), [ADR-004](docs/decisions/ADR-004-render-api-vercel-frontend.md), [ADR-005](docs/decisions/ADR-005-opt-in-live-explanations.md), [ADR-006](docs/decisions/ADR-006-weighted-trend-release-model.md)
- **Next session:** #142, #145, #143 in sequence; then #141 and N1 (Dependabot).
