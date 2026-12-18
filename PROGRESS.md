# Progress

## Current state
- **As of:** 2026-12-18
- **Branch status:** `main` = v1.0.0 release; `dev` = integration, level with `main` after the 2026-12-16 recruiter-cleanup release.
- **Health:** good; 452 Python and 212 frontend tests pass, ruff and ESLint clean.
- **Next up:** owner decides whether to enable live explanations on Render (`EXPLAIN_LIVE_ENABLED=1` plus `OPENAI_API_KEY`; per-client limits now work, #91); owner confirms the #150 promotion thresholds before FY2026/27 data is published; owner records `DATAZONE_BOUNDARIES_SHA256` on the next pinned boundary download (#127). Drop `LEGACY_FORECAST_COLUMNS` from `glasgowzones.csv` with the next data release (#82).

## Session log (newest first)

### 2026-12-18: Render proxy hops measured (#91)
- **Done:** logged client identity on the live Render service. Render presets `FORWARDED_ALLOW_IPS=*` (spoofable), the peer is `127.0.0.1`, and `X-Forwarded-For` ends with a Cloudflare edge and a Render 10.x hop. `render.yaml` now trusts loopback, `10.0.0.0/8` and Cloudflare's ranges; verified live that the client's own address is resolved and forged entries are ignored. Test pins the observed hop chain to the `render.yaml` value. #91 closed.
- **In progress:** none.
- **Blocked:** none.
- **Decisions:** live explanations stay off (`EXPLAIN_LIVE_ENABLED=0`) until the owner chooses to turn them on.

### 2026-12-16: Recruiter cleanup release (v1.0.0)
- **Done:** cold-start retry so a sleeping Render API shows the wake hint for up to 90 s instead of an error (#173, PR #174 and the review fix); live-explanation client admitted before construction and closed after each call (#134, PR #175); dead CSS and the unused `TopRiskAreas` component removed (#82, PR #176). 76 stale branches deleted (all had merged or closed PRs). Feature, redesign and refactor issues closed as not planned (#63 to #66, #86, #87, #139, #140, #149).
- **In progress:** none.
- **Blocked:** #91 needs a Render deploy with `EXPLAIN_LOG_CLIENT_IDENTITY=1` to find the proxy CIDR; the code side is done and live explanations stay off on Render until then.
- **Decisions:** #82's refactor items (WardRankRow, splitting WardExplorer, code-splitting, tokens, pipeline `common.py`, notebook) are out of scope for a fixes-only release.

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
