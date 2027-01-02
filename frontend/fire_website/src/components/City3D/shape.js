/** Plain geometry of GeoJSON shapes, in degrees unless a name says metres. Nothing here knows the map. */
const EARTH_M = 6_371_000;
const METRES_PER_DEGREE = 111_195;
const radians = (degrees) => (degrees * Math.PI) / 180;

export const polygonsOf = ({ type, coordinates }) => (type === 'Polygon' ? [coordinates] : coordinates);

/** Metres between two [lon, lat] places, as the crow flies. */
export function metresBetween([lon1, lat1], [lon2, lat2]) {
  const [across, up] = [radians(lon2 - lon1) / 2, radians(lat2 - lat1) / 2];
  const part = Math.sin(up) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(across) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(part));
}

/** Turns places near `origin` into metres east and north of it. */
export function flatAround([lon, lat]) {
  const across = Math.cos(radians(lat)) * METRES_PER_DEGREE;
  return {
    to: ([x, y]) => [(x - lon) * across, (y - lat) * METRES_PER_DEGREE],
    from: ([x, y]) => [lon + x / across, lat + y / METRES_PER_DEGREE],
  };
}

export function inRing([x, y], ring) {
  let inside = false;
  for (let i = 1; i < ring.length; i += 1) {
    const [[x1, y1], [x2, y2]] = [ring[i - 1], ring[i]];
    if ((y1 > y) !== (y2 > y) && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
  }
  return inside;
}

/** Whether a shape holds a point. Its courtyards do not count. */
export const holds = (geometry, point) => polygonsOf(geometry)
  .some(([outer, ...holes]) => inRing(point, outer) && !holes.some((hole) => inRing(point, hole)));

/** Metres from a place to the nearest point of a line of places. */
export function metresToLine(point, line) {
  const flat = line.map(flatAround(point).to);
  return Math.min(...flat.slice(1).map(([bx, by], i) => {
    const [ax, ay] = flat[i];
    const [x, y] = [bx - ax, by - ay];
    const t = Math.min(1, Math.max(0, -(ax * x + ay * y) / (x * x + y * y || 1)));
    return Math.hypot(ax + t * x, ay + t * y);
  }));
}

/** [west, south, east, north] */
export function boxOf(geometry) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of polygonsOf(geometry).flat(2)) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

/** A [lon, lat] inside a shape and near its middle: halfway across it at the height of its middle, where it is widest. */
export function insidePoint(geometry) {
  const largest = polygonsOf(geometry).map((rings) => ({ rings, box: boxOf({ type: 'Polygon', coordinates: rings }) }))
    .reduce((a, b) => ((b.box[2] - b.box[0]) * (b.box[3] - b.box[1]) > (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) ? b : a));
  const [, south, , north] = largest.box;
  const y = (south + north) / 2;
  const walls = largest.rings.flatMap((ring) => ring.slice(1).flatMap(([x2, y2], i) => {
    const [x1, y1] = ring[i];
    return (y1 > y) !== (y2 > y) ? [x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)] : [];
  })).sort((a, b) => a - b);
  let [west, east] = [walls[0], walls[1]];
  for (let i = 2; i < walls.length; i += 2) if (walls[i + 1] - walls[i] > east - west) [west, east] = [walls[i], walls[i + 1]];
  return [(west + east) / 2, y];
}

const signedArea = (flat) => flat.slice(1).reduce((sum, [x, y], i) => sum + flat[i][0] * y - x * flat[i][1], 0) / 2;

/** Square metres on the ground, without the courtyards. */
export function areaM2(geometry) {
  const { to } = flatAround(polygonsOf(geometry)[0][0][0]);
  const size = (ring) => Math.abs(signedArea(ring.map(to)));
  return polygonsOf(geometry).reduce((sum, [outer, ...holes]) => sum + size(outer) - holes.reduce((all, hole) => all + size(hole), 0), 0);
}

/** A polygon whose every wall stands `metres` further out, so that it can be drawn around the one it was made from. */
export function widened({ coordinates: [outer, ...holes] }, metres) {
  const { to, from } = flatAround(outer[0]);
  const move = (ring, outwards) => {
    const flat = ring.map(to);
    const side = Math.sign(signedArea(flat)) * outwards;
    const corners = flat.slice(1);
    const moved = corners.map(([x, y], i) => {
      const [before, after] = [corners.at(i - 1), corners[(i + 1) % corners.length]];
      const normal = ([ax, ay], [bx, by]) => {
        const length = Math.hypot(bx - ax, by - ay) || 1;
        return [((by - ay) / length) * side, (-(bx - ax) / length) * side];
      };
      const [first, second] = [normal(before, [x, y]), normal([x, y], after)];
      /** Not past twice the distance, or a sharp corner would become a spike. */
      const reach = metres / Math.max(0.5, (1 + first[0] * second[0] + first[1] * second[1]));
      return from([x + (first[0] + second[0]) * reach, y + (first[1] + second[1]) * reach]);
    });
    return [moved.at(-1), ...moved];
  };
  return { type: 'Polygon', coordinates: [move(outer, 1), ...holes.map((hole) => move(hole, -1))] };
}
