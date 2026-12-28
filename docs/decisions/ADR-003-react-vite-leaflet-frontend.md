# ADR-003: React, Vite and Leaflet single-page frontend with URL state

- **Status:** superseded by ADR-008 ([one map](ADR-008-one-maplibre-map.md)) for the map; React, Vite and state in the URL stay
- **Date:** 2026-12-15
- **Advisor review:** Approve (2026-12-15)

## Context
Recorded during onboarding. `frontend/fire_website` is a React 19 app built with Vite 8. Maps use Leaflet 1.9 with react-leaflet 5, and a MapLibre GL vector basemap (OpenFreeMap styles) loaded lazily through `@maplibre/maplibre-gl-leaflet`. There is no router and no global store: view state (view, ward, year, measure, source) lives in URL query params (`useAppLocation.js`, PR #112), and API access goes through one hook (`useApiResource.js`) with timeouts and cold-start hints. Styling is plain per-component CSS. Tests use Vitest, jsdom and Testing Library.

## Decision
Keep a small React SPA with Leaflet for the map, URL query params as the single source of view state, and no additional state or routing library.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| React + Vite + Leaflet, URL state (chosen) | Small dependency set, shareable and Back-safe links, easy to test | Large components (`App.jsx`, `WardExplorer.jsx`) and large CSS files; manual URL parsing |
| Next.js | Routing, SSR | Unneeded for a static dashboard; extra hosting surface |
| MapLibre GL only | Vector rendering throughout | Rewrites working Leaflet layers and their tests |

## Consequences
Easier: deploy as static files, deep links. Harder: the vector basemap chunk is about 1.08 MB (lazy loaded); components and CSS need splitting as features grow (#82, #87).

## Advisor notes
Approve, no changes.
