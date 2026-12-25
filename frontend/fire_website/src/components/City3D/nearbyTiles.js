// MapLibre draws a feature only while its own tile is in view. A block that overhangs its tile would vanish
// in a close view of the overhanging end, so tiles just out of view are kept as well.
import { mercator } from './pickRay';

const EARTH_M = 40_075_017;

/** The corners of the ground on screen, in Web Mercator (the world 1 across), taking the ground as flat. */
export function groundInView(map) {
  const { lng, lat } = map.getCenter();
  const [x, y] = mercator([lng, lat]);
  const [pitch, bearing, fov] = [map.getPitch(), map.getBearing(), map.getVerticalFieldOfView()].map((angle) => (angle * Math.PI) / 180);
  const { clientWidth, clientHeight } = map.getContainer();
  const [right, up] = [clientWidth / 2, clientHeight / 2];
  const distance = up / Math.tan(fov / 2);
  const height = distance * Math.cos(pitch);
  const world = 512 * 2 ** map.getZoom();
  return [[-right, up], [right, up], [right, -up], [-right, -up]].map(([dx, dy]) => {
    // Along the corner's sight line until it meets the ground (at a steep tilt, very far off).
    const reach = height / Math.max(height - dy * Math.sin(pitch), distance / 1000);
    const ahead = reach * (distance * Math.sin(pitch) + dy * Math.cos(pitch)) - distance * Math.sin(pitch);
    const aside = reach * dx;
    return [
      x + (aside * Math.cos(bearing) + ahead * Math.sin(bearing)) / world,
      y + (aside * Math.sin(bearing) - ahead * Math.cos(bearing)) / world,
    ];
  });
}

/** Whether two convex outlines meet: they do unless a line along one of their sides separates them. */
function meet(a, b) {
  return [a, b].every((shape) => shape.every(([x1, y1], i) => {
    const [x2, y2] = shape[(i + 1) % shape.length];
    const [first, second] = [a, b].map((points) => points.map(([x, y]) => (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)));
    return Math.max(...first) >= Math.min(...second) && Math.max(...second) >= Math.min(...first);
  }));
}

const square = ({ z, x, y }, margin) => {
  const [left, top, right, bottom] = [x / 2 ** z - margin, y / 2 ** z - margin, (x + 1) / 2 ** z + margin, (y + 1) / 2 ** z + margin];
  return [[left, top], [right, top], [right, bottom], [left, bottom]];
};

/**
 * `tiles` and those beside them that are out of view by less than `metres`. A tile well inside the view that
 * MapLibre left out is too far away to matter and stays out. Levels below `minzoom` are left alone.
 */
export function withNearby(tiles, { view, metres, minzoom, hasTile }) {
  const latitude = 2 * Math.atan(Math.exp(Math.PI * (1 - 2 * view[2][1]))) - Math.PI / 2;
  const margin = metres / (EARTH_M * Math.cos(latitude));
  const name = ({ z, x, y }) => `${z}/${x}/${y}`;
  const known = new Set(tiles.map((tile) => name(tile.canonical)));
  const nearby = [];
  for (const tile of tiles) {
    const { z, x, y } = tile.canonical;
    if (z < minzoom) continue;
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const beside = { z, x: x + dx, y: y + dy };
      if (known.has(name(beside))) continue;
      known.add(name(beside));
      if (!meet(view, square(beside, margin)) || meet(view, square(beside, -margin))) continue;
      const id = new tile.constructor(tile.overscaledZ, tile.wrap, z, beside.x, beside.y);
      if (hasTile(id)) nearby.push(id);
    }
  }
  return [...tiles, ...nearby];
}

/**
 * Makes these sources keep the tiles within `metres` of the view. MapLibre has no public setting for it, so
 * this adds to the list of tiles each source is about to keep; `check:city3d` fails if an upgrade breaks it.
 */
export function keepNearbyTiles(map, sources, { metres, minzoom }) {
  for (const id of sources) {
    const manager = map.style?.tileManagers?.[id];
    if (!manager) continue;
    const keep = Object.getPrototypeOf(manager)._updateRetainedTiles;
    manager._updateRetainedTiles = (tiles, zoom) => keep.call(manager, withNearby(tiles, {
      view: groundInView(map), metres, minzoom, hasTile: (tile) => manager.getSource().hasTile?.(tile) ?? true,
    }), zoom);
  }
}
