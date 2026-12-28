/** How things come and go on the map: over a stretch of zoom, or for a moment, and never at once. */
const FADE_MS = 450;

/** A number that changes with the zoom: over(8, 0, 9, 1) goes from 0 to 1 between those two. */
export const over = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];

/**
 * The opacity of a fill or a line, or none if `opacity` is missing, reached gradually. Not on the hills: MapLibre
 * redraws ground draped on terrain when a change starts and not while it goes on, so it would stay half changed.
 */
export const fadeTo = (kind, opacity, hills) => ({
  [`${kind}-opacity`]: opacity || 0, [`${kind}-opacity-transition`]: { duration: hills ? 0 : FADE_MS, delay: 0 },
});

/** Three quarters of the way up is done in the first third of a zoom level. */
const QUICK_START = 0.01;
/**
 * Heights at whole zoom levels: blocks rise out of the ground as the reader zooms in. MapLibre works the heights out for
 * the zoom of a tile and the one after it. Far off in a tilted view tiles are coarser than the map, so what they draw
 * has to be at its full height one level on.
 */
export const rising = (...stops) => ['interpolate', ['exponential', QUICK_START], ['zoom'], ...stops];
