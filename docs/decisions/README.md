# Architecture decision records

| ADR | Title | Status | Date |
|---|---|---|---|
| [ADR-001](ADR-001-precomputed-data-read-only-api.md) | Serve precomputed, committed data from a read-only API | accepted | 2026-12-15 |
| [ADR-002](ADR-002-hash-pinned-offline-pipeline.md) | Offline, hash-pinned data pipeline | accepted | 2026-12-15 |
| [ADR-003](ADR-003-react-vite-leaflet-frontend.md) | React, Vite and Leaflet single-page frontend with URL state | superseded by ADR-008 (the map only) | 2026-12-15 |
| [ADR-004](ADR-004-render-api-vercel-frontend.md) | Host the API on Render and the frontend on Vercel | accepted (unverified) | 2026-12-15 |
| [ADR-005](ADR-005-opt-in-live-explanations.md) | Template explanations by default, live LLM explanations opt-in and bounded | accepted | 2026-12-15 |
| [ADR-006](ADR-006-weighted-trend-release-model.md) | Release the recency-weighted ward trend as the point forecast, with intervals withheld | accepted | 2026-12-15 |
| [ADR-007](ADR-007-maplibre-3d-view-beside-leaflet.md) | MapLibre 3D city view beside the Leaflet map | superseded by ADR-008 | 2026-12-23 |
| [ADR-008](ADR-008-one-maplibre-map.md) | One MapLibre map, flat from high up and 3D closer in | accepted | 2026-12-28 |
| [ADR-009](ADR-009-uk-area-risk-model.md) | A yearly fire risk model for the UK, released as static files | accepted | 2026-12-28 |
| [ADR-010](ADR-010-london-building-risk.md) | Risk levels for single buildings in London, from a small neural network | accepted | 2026-12-28 |
| [ADR-011](ADR-011-learning-loop.md) | The model learns every year, and a rival may replace it only by winning | proposed | 2026-12-28 |
| [ADR-012](ADR-012-traffic-readings-in-a-release.md) | Save the council's traffic readings with GitHub, in a release | accepted (how its runs start: ADR-013) | 2026-12-28 |
| [ADR-013](ADR-013-each-recorder-run-starts-the-next.md) | Each run of the traffic recorder starts the next | accepted | 2026-12-30 |
| [ADR-014](ADR-014-prometheus-metrics.md) | Prometheus metrics from the API, sent out while it is awake | accepted | 2026-12-31 |
| [ADR-015](ADR-015-smoothness-reports.md) | The page reports how smooth a visit was, through a function on Vercel | accepted | 2026-12-31 |
| [ADR-016](ADR-016-years-ahead.md) | Look 5, 10, 15 and 20 years ahead, with a range that widens | accepted | 2026-12-31 |
| [ADR-017](ADR-017-one-goal-three-questions.md) | One goal, three questions, and a test for every feature | accepted | 2026-12-31 |

Status is one of: proposed, accepted, superseded by ADR-NNN, rejected.
New ADRs use `ADR-template.md`. Number them in order: `ADR-001-short-title.md`.
ADR-001 to ADR-006 were recorded retroactively during onboarding on 2026-12-15.
