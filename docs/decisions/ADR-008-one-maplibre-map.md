# ADR-008: One MapLibre map, flat from high up and 3D closer in

- **Status:** proposed (the owner asked for it on 2026-12-28; accepted when the owner approves the release)
- **Date:** 2026-12-28
- **Advisor review:** pending
- **Relation:** supersedes ADR-007 and the map part of ADR-003

## Context
Fire Sight had three pages: an overview, a flat Leaflet ward map and, since ADR-007, a 3D map beside it. Two map stacks had to be kept in step in colour, wording and design, and a reader had to choose a page before seeing anything. ADR-007 left the need for both to be reviewed. The owner asked to drop the 2D map and make the 3D map the default: 2D when seen from high up, 3D by itself when zoomed in.

## Decision
The page is one MapLibre map. It opens on the whole city, flat, and leans back to 60 degrees between zoom 12 and 14.5. The Leaflet ward map and the overview page are removed.

Rules that follow, besides those of ADR-007, which still hold (declarative layers, panels that never read from the map, at most 3 MB of our own data before the first usable view, one failed layer never hides another):
- The tilt is a function of the zoom. It never jumps, and zooming out ends flat, whatever the reader did by hand.
- The map and its figures work while the API sleeps. Only what needs the API waits for it: "Why this ward" in the menu.
- Without WebGL2 a model of the wards, drawn in SVG, stands where the map would be. The figures, the ward choice and the lists work with it.
- Old links open: `ward` is read, retired parameters are dropped.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| One MapLibre map, tilt from the zoom (chosen) | One map to maintain; the reader never chooses between 2D and 3D; the first view needs less data than before (0.98 MB against 1.76 MB on a wide screen) | No second map as a fallback; some features of the ward map go |
| Keep both, open on the 3D map | Nothing is lost | Still two stacks, and still two answers to one question |
| A 2D/3D button on one map | The reader decides | One more control, for what the zoom already says |
| MapLibre's globe or a jump to 3D at one zoom | Less code | A globe does nothing for one city; a jump is disorienting |

## Consequences
Easier: one place for every new layer; three packages fewer (`leaflet`, `react-leaflet`, `@maplibre/maplibre-gl-leaflet`) and about 7,000 lines less; a visitor sees the whole city at once.

Harder, or gone:
- Gone from the page: the overview and its top five wards (the menu lists all 23), colouring by baseline score (it is a figure in "Why this ward"), sample data, the 14 sample premises, the event feed, comparing two years, pinning a ward, texture patterns and custom raster tiles. The API routes behind them stay.
- A browser without WebGL2 has the model of the wards, without streets.
- Buildings start at zoom 13, so the flat view shows wards and streets, and no buildings.
- `transformCameraUpdate` is public MapLibre API, but what it is given during a gesture is not documented in detail. `check:city3d` zooms with the wheel in both directions and fails if the tilt jumps or does not come back.

## Advisor notes
Not reviewed yet. Risks to look at: a tilting map can trouble people who are sensitive to motion. The tilt moves only with the reader's own zoom, never by itself, and places are reached by a jump when reduced motion is asked for.
