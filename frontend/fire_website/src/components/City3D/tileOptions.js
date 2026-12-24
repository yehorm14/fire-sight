// MapLibre's default slices vector tiles above their last zoom, keeping 128 units around each slice. A
// z12 building tile would then be cut into z15 pieces, and a footprint crossing a cut would be trimmed or
// drawn as parts on different ground levels. Left undefined, tiles are scaled up and never cut.
// scripts/check-city3d-buildings.mjs draws every block with these options.
export const TILE_OPTIONS = { zoomLevelsToOverscale: undefined };
