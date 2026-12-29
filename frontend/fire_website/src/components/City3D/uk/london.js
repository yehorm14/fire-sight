import { boxOf, holds, polygonsOf, widened } from '../shape';

/** Levels for single buildings in London, homes left out (ADR-010). Nothing here fetches or knows the map. */
export const isLondon = (council) => council?.startsWith('E09') ?? false;

/** The street map draws buildings from this zoom on. The files are asked for a little earlier. */
export const LEVELS_ZOOM = 14;
export const LEVELS_FROM = 13.5;
/** The nearest boroughs: a tilted map sees many more, too far off to make out a building. */
export const MOST_BOROUGHS = 5;

/** From the highest. The colours are those of the ward map for its three upper steps. */
export const LEVELS = [{ level: 3, label: 'Highest' }, { level: 2, label: 'High' }, { level: 1, label: 'Raised' }];

/** The outlines are drawn over the street map's own buildings, so they stand this much further out. */
export const LEVEL_SKIN_M = 0.4;
/** What the street map gives a building whose height nobody has mapped. */
const UNMAPPED_M = 5;

/** A borough's file as { outlines, shapes }: what a picked building is compared with, and what the map draws. */
export function readBorough({ features }) {
  return {
    outlines: features.map(({ geometry, properties: { level } }) => ({ geometry, level, box: boxOf(geometry) })),
    shapes: features.flatMap(({ geometry, properties: { level, height = UNMAPPED_M } }) => polygonsOf(geometry).map((coordinates) => ({
      type: 'Feature', properties: { level, height: height + LEVEL_SKIN_M }, geometry: widened({ coordinates }, LEVEL_SKIN_M),
    }))),
  };
}

const size = ([west, south, east, north]) => Math.max(0, east - west) * Math.max(0, north - south);
/** How far two boxes are the same: 1 for equal, 0 for apart. */
function sameness(a, b) {
  const both = size([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  return both / (size(a) + size(b) - both);
}

/**
 * The level of a building picked on the street map, { at, box } of building/look.js, or 0 for one that is not listed.
 * The two maps can cut a building up differently, so a part of a listed one has the level of the whole.
 */
export function levelOf({ at, box }, outlines) {
  const [best] = outlines.map((outline) => ({ ...outline, same: sameness(outline.box, box) })).sort((a, b) => b.same - a.same);
  if (best?.same > 0.5) return best.level;
  return outlines.find(({ geometry }) => holds(geometry, at))?.level ?? 0;
}
