# ADR-007: MapLibre 3D city view beside the Leaflet map

- **Status:** superseded by ADR-008 ([one map](ADR-008-one-maplibre-map.md)) (accepted by the owner, 2026-12-24)
- **Date:** 2026-12-23
- **Advisor review:** Approve with changes (2026-12-23); release approved (2026-12-24)
- **Relation:** amends ADR-003 (adds a second view), does not supersede it

## Context
Planners asked to see ward fire counts, building heights, ground shape and flood extents together for the whole city. Leaflet draws flat maps only. ADR-003 rejected "MapLibre GL only" because it would rewrite working Leaflet layers and their tests. It did not consider MapLibre as a second view. `maplibre-gl` is already a runtime dependency (the lazy vector basemap), so a 3D view adds no package.

A prototype at `/?view=3d` proved the idea with 280 KB of central buildings on flat ground. Release 1 covers 23 wards with 61,470 building footprints and LiDAR terrain, a year slider (2009 to 2028), SEPA flood extents and optional live traffic. WebGL2 is not available in every browser, a 3D canvas is not readable by a screen reader, and the data is far larger than the ward map's.

## Decision
Add a separate, lazily loaded MapLibre view at `/?view=3d`, and keep the Leaflet ward map as the default map and the fallback. The 3D view reads committed static files from the frontend origin (contract in `docs/CITY3D.md`), keeps shareable state in URL query params, and gives everything drawn in 3D a text form that works without the canvas. No new runtime dependency and no state library.

Rules that follow from the decision:
- Map layers are declarative. Each layer module is a pure function from state to MapLibre sources and layers. One core module builds the whole style and applies it with `setStyle(style, { diff: true })`.
- Panels never read from the map. Counts and lists come from the data files, so they work when WebGL is missing.
- The first usable view downloads at most 3 MB of our own data. It opens on a still camera, not a flight.
- One failed layer never hides another.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Separate MapLibre view beside Leaflet (chosen) | No new dependency; the ward map and its tests stay as they are; a fallback exists already; can be removed cleanly | Two map stacks to maintain; ward colours and wording must be shared so the views agree |
| Replace Leaflet with MapLibre | One map stack | Rejected in ADR-003: rewrites working layers and tests. No fallback without WebGL |
| 3D inside the Leaflet map through the existing adapter | One screen | The adapter is a flat, non-interactive basemap: no pitch, terrain or picking |
| deck.gl, Three.js or CesiumJS | More 3D effects, 3D Tiles support | A large new runtime dependency for effects release 1 does not need |
| Serve the 3D data from the API | One data origin | Cold starts of about a minute on Render, about 24 MB of files through one worker, no benefit for static files |
| Hosted 3D tiles from a commercial provider | No data to build | Key, cost and tracking; heights could not be traced to a source |

## Consequences
Easier: new layers are added as one folder with a small, testable interface; links reproduce a view; the 3D view works while the API is asleep.

Harder:
- The repository and each deployment grow by up to 30 MB of data (about 24 MB on 2026-12-24).
- `wards.geojson` repeats released counts and forecasts. `backend/tests/test_city3d_fires.py` fails if they drift from the release, so `fires.py` must be rerun with every forecast release.
- The view downloads the MapLibre chunk (about 1.08 MB) and worker (about 0.52 MB), before compression, on top of the data budget. Both stay lazy.
- The Content Security Policy allows one council path for connections only, `https://api.glasgow.gov.uk/traffic/v1/movement/`, not the whole host (`frontend/fire_website/csp-config.mjs`).
- `nearbyTiles.js` wraps a private MapLibre method (`_updateRetainedTiles`) so that blocks reaching past their tile stay drawn. `maplibre-gl` is therefore pinned to exactly 6.22.0, and `npm run check:city3d` must pass before any upgrade.
- On an emulated phone with slow 4G and a 4 times slower processor, the ward figures show at about 2 s and the map is ready at about 13 s.
- Building tiles start at zoom 13, so the whole-city camera shows wards and terrain but no buildings.
- Two views can disagree in colour or wording. The 3D view therefore reuses `forecastBands.js` and `wardAppearance.js`.

Follow-up: review the need for both map stacks when release 2 is planned. Data files have no content hash in their names and refer to each other, so `/data/city3d/` is served with `Cache-Control: public, max-age=0, must-revalidate`: a browser asks before reusing a file (an unchanged one costs a short 304 answer), so a release never leaves a visitor with old files beside new ones on the next load. A short `max-age` was rejected because a mix would last that long, and MapLibre would also reload tiles in an open view each time it ran out. Long cache times would need hashed file names first.

## Advisor notes
Approve with changes. Required before release, all done by 2026-12-24:
1. Remove the opening flight. With whole-city data it downloads 3.98 MB; a still camera over the centre at zoom 15 needs 1.32 MB on desktop and 1.17 MB on a phone (measured 2026-12-23, MapLibre 6.22).
2. Correct the terrain bounds. The north bound is rounded past a tile edge, so tilted views request two tiles that do not exist.
3. Check for WebGL2 before downloading MapLibre, and keep every panel working without it.
4. Do not release the flood panel on fixture data. It needs the real SEPA tiles and ward text files.

Risks: phone memory and frame rate with 61,470 buildings are not yet measured on a real device. Flood extents beside named streets can be read as a prediction, so the wording rules in `docs/CITY3D.md` apply to every label. The council traffic feed is outside our control and states no unit.
