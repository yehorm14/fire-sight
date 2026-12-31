// Which block is drawn at a point of the map. MapLibre's own hit test projects the corners of each block to
// the screen: a corner behind the camera comes out back to front, so a block that reaches there seems to cover
// most of the screen, and depths between corners are not in perspective. Here the sight line is followed
// through the blocks instead, as the renderer draws them, so nothing behind the camera can be hit.
// Everything it needs comes from MapLibre's public API.

const EARTH_M = 40_075_017;
// As in MapLibre's shader: a block's walls start this far below its ground, so that none hangs over a slope.
const BASEMENT_M = 10;
// MapLibre draws nothing nearer the camera than the map's height over this.
const NEAR_PLANE = 50;
// Some footprints lie inside others and share a wall. Of faces this close, as a share of the distance, the one
// drawn last shows.
const SAME = 1e-7;
const radians = (degrees) => (degrees * Math.PI) / 180;

/** Web Mercator, with the whole world 1 across. */
export const mercator = ([lon, lat]) => [(lon + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)];

/**
 * The sight line through a screen point: at `t` it is at `from + t * along`, as x and y in Web Mercator and a
 * height in metres. The camera is at 0, and `t` grows with the depth in the picture. It is followed from `start`
 * to `end`, where it meets `ground`: the place on the terrain that MapLibre gives for the point.
 */
export function sightLine(map, point, ground) {
  const { lng, lat } = map.getCenter();
  const [pitch, bearing, fov] = [map.getPitch(), map.getBearing(), map.getVerticalFieldOfView()].map(radians);
  const { clientWidth, clientHeight } = map.getContainer();
  // In screen pixels, as MapLibre does: its world is 512 of them across at zoom 0.
  const distance = clientHeight / 2 / Math.tan(fov / 2);
  const world = 512 * 2 ** map.getZoom();
  const metre = world / (EARTH_M * Math.cos(radians(lat)));
  // The picture's centre is straight ahead of the camera at `distance`; the point is this far beside and above it.
  const [right, up] = [point.x - clientWidth / 2, clientHeight / 2 - point.y];
  // Never quite straight down, which would have no direction on the ground.
  const ahead = distance * Math.sin(pitch) + up * Math.cos(pitch) || 1e-6;
  const flat = ([aside, forward]) => [
    (aside * Math.cos(bearing) + forward * Math.sin(bearing)) / world,
    (aside * Math.sin(bearing) - forward * Math.cos(bearing)) / world,
  ];
  const along = [...flat([right, ahead]), (up * Math.sin(pitch) - distance * Math.cos(pitch)) / metre];
  const back = flat([0, distance * Math.sin(pitch)]);
  const [x, y] = mercator([lng, lat]);
  const from = [x - back[0], y - back[1], (map.getCenterElevation() ?? 0) + (distance * Math.cos(pitch)) / metre];
  // The nearest place on the line to the ground, all three axes in pixels, holds at any tilt.
  const [gx, gy] = mercator([ground.lng, ground.lat]);
  const scale = [world, world, metre];
  const toGround = [gx, gy, map.queryTerrainElevation(ground) ?? 0].map((value, i) => (value - from[i]) * scale[i]);
  const line = along.map((value, i) => value * scale[i]);
  const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  return { from, along, start: clientHeight / NEAR_PLANE / distance, end: dot(toGround, line) / dot(line, line) };
}

/** Where the line crosses the outlines, seen from above, nearest first. Courtyards count with the outlines. */
function crossings(rings, { from: [x, y], along: [dx, dy] }) {
  const found = [];
  for (const ring of rings) {
    let [ax, ay] = ring[ring.length - 1];
    let a = (ax - x) * dy - (ay - y) * dx;
    for (const [bx, by] of ring) {
      const b = (bx - x) * dy - (by - y) * dx;
      if ((a > 0) !== (b > 0)) {
        const share = a / (a - b);
        const t = ((ax + share * (bx - ax) - x) * dx + (ay + share * (by - ay) - y) * dy) / (dx * dx + dy * dy);
        if (t > 0) found.push(t);
      }
      [ax, ay, a] = [bx, by, b];
    }
  }
  return found.sort((first, second) => first - second);
}

/**
 * Where a sight line first meets the outside of a block, or Infinity. As drawn, a face is not seen from inside
 * the block, nor before `start` (too near the camera) or after `end` (behind the ground).
 */
export function meetsBlock(rings, line, groundAndHeight) {
  const cuts = crossings(rings, line);
  if (!cuts.length) return Infinity;
  const { from: [, , camera], along: [, , rise], start, end } = line;
  const [ground, height] = groundAndHeight();
  const [top, bottom] = [ground + height, ground - BASEMENT_M];
  const roof = rise < 0 ? (top - camera) / rise : Infinity;
  const seen = (t) => t >= start && t <= end;
  // An odd number of crossings ahead: the camera is over the footprint, or in the block.
  if (cuts.length % 2) cuts.unshift(0);
  for (let i = 0; i < cuts.length; i += 2) {
    const [enters, leaves] = [cuts[i], cuts[i + 1]];
    const level = camera + enters * rise;
    if (enters > 0 && level <= top && level >= bottom && seen(enters)) return enters;
    if (roof >= enters && roof <= leaves && seen(roof)) return roof;
  }
  return Infinity;
}

/** A tile's block as the parts MapLibre draws, each on the ground at the average of its own corners. */
function shapes(feature) {
  const { type, coordinates } = feature.geometry;
  return (type === 'Polygon' ? [coordinates] : coordinates).map((outlines) => {
    const corners = outlines.flatMap((ring) => ring.slice(1));
    const middle = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length);
    return { feature, outlines, rings: outlines.map((ring) => ring.slice(1).map(mercator)), middle };
  });
}

/**
 * Returns a function that gives the block drawn at a screen point, as { properties, geometry, part }, or null. `ground`
 * is the place MapLibre gives for the point, `height` the property that holds the metres. `part` is the one polygon
 * that was hit: tiles of the street map hold all buildings of a height as one shape.
 */
export function blockPicker(map, layerIds, height = 'height') {
  /** Read from the tiles when it is first asked about, and kept while the same blocks show: cars can move meanwhile. */
  let drawn = null;
  for (const change of ['move', 'data', 'styledata']) map.on(change, () => { drawn = null; });
  const read = () => layerIds.flatMap((id) => {
    const layer = map.getLayer(id);
    if (!layer || map.getZoom() < layer.minzoom) return [];
    return map.querySourceFeatures(layer.source, { sourceLayer: layer.sourceLayer, filter: map.getFilter(id), validate: false }).flatMap(shapes);
  });
  return (point, ground) => {
    drawn ??= read();
    const line = sightLine(map, point, ground);
    let [nearest, block] = [Infinity, null];
    for (const { feature, outlines, rings, middle } of drawn) {
      const at = meetsBlock(rings, line, () => [map.queryTerrainElevation(middle) ?? 0, feature.properties[height]]);
      if (at < Infinity && at <= nearest * (1 + SAME)) [nearest, block] = [at, { feature, outlines }];
    }
    if (!block) return null;
    const { properties, geometry } = block.feature;
    return { properties, geometry, part: { type: 'Polygon', coordinates: block.outlines } };
  };
}
