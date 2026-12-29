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

/** A coloured building is drawn over the street map's own, so it stands this much further out. */
export const LEVEL_SKIN_M = 0.4;

/** Listed buildings by squares of about 200 m, so that few have to be compared with a given one. */
const CELL = 0.002;
function cellsOf([west, south, east, north]) {
  const cells = [];
  for (let x = Math.floor(west / CELL); x <= Math.floor(east / CELL); x += 1) {
    for (let y = Math.floor(south / CELL); y <= Math.floor(north / CELL); y += 1) cells.push(`${x},${y}`);
  }
  return cells;
}

/** A borough's file as a Map from cell to its listed buildings, { geometry, level, box }. */
export function readBorough({ features }) {
  const listed = new Map();
  for (const { geometry, properties: { level } } of features) {
    const building = { geometry, level, box: boxOf(geometry) };
    for (const cell of cellsOf(building.box)) listed.set(cell, [...(listed.get(cell) ?? []), building]);
  }
  return listed;
}

const size = ([west, south, east, north]) => Math.max(0, east - west) * Math.max(0, north - south);
/** How far two boxes are the same: 1 for equal, 0 for apart. */
function sameness(a, b) {
  const both = size([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  return both / (size(a) + size(b) - both);
}

/**
 * The level of a building of the street map, { at, box } with `at` its middle, or 0 for one that is not listed.
 * The two maps can cut a building up differently, so a part of a listed one has the level of the whole.
 * An outline that is listed twice has the higher of its levels.
 */
export function levelOf({ at, box }, boroughs) {
  const near = boroughs.flatMap((listed) => cellsOf(box).flatMap((cell) => listed.get(cell) ?? []));
  let [best, same] = [null, 0.5];
  for (const building of near) {
    const how = sameness(building.box, box);
    if (how > same || (best && how === same && building.level > best.level)) [best, same] = [building, how];
  }
  return (best ?? near.find(({ geometry }) => holds(geometry, at)))?.level ?? 0;
}

/**
 * Makes levelShapes(features, boroughs): the street map's listed buildings, to be drawn in the colour of their level.
 * `features` are its building shapes, each of them all buildings of one height in a tile. Its own shapes are used, so
 * that a tower is coloured up to its roof. It is asked again after every move, mostly about the same buildings, so what
 * it found for the last ones is kept, and the same answer is the same object.
 */
export function levelFinder() {
  let [known, about] = [new Map(), null];
  let last = { type: 'FeatureCollection', features: [] };
  return (features, boroughs) => {
    const before = boroughs === about ? known : new Map();
    [known, about] = [new Map(), boroughs];
    const shapes = [];
    for (const { geometry, properties: { render_height: height, render_min_height: base = 0 } } of features) {
      for (const coordinates of polygonsOf(geometry)) {
        const box = boxOf({ type: 'Polygon', coordinates });
        const key = `${box},${height},${base},${coordinates[0].length}`;
        let shape = before.get(key);
        if (shape === undefined) {
          const level = levelOf({ at: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box }, boroughs);
          shape = level ? {
            type: 'Feature', properties: { level, height: height + LEVEL_SKIN_M, base }, geometry: widened({ coordinates }, LEVEL_SKIN_M),
          } : null;
        }
        known.set(key, shape);
        if (shape) shapes.push(shape);
      }
    }
    if (shapes.length !== last.features.length || shapes.some((shape, i) => shape !== last.features[i])) last = { ...last, features: shapes };
    return last;
  };
}
