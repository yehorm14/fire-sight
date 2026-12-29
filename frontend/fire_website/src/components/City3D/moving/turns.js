/**
 * Where streets meet. The files hold each street as a line of its own, so a car that comes to the end of one, or to a
 * place where fewer drive on, has to turn into another. It takes over the place of a car that is due to come onto that
 * street there, so each street still carries as many as its timetable says.
 */
import { LANE_M } from './place';
import { FIRST, SAMPLE, SIDE, X, Y } from './tracks';

const CELL_M = 6;
/** Lines that come this close to a place pass through it. */
const MEETS_M = 4;
/** Nobody turns back the way they came, or into a street they are nearly past the end of. */
const [SHARPEST, STRAIGHT] = [2.6, 0.4];
const ROOM_M = 25;
const [CORNER_M, SHORTEST_CORNER_M] = [4.5, 3];
export const ROADSIDE_LIGHT_M = 30;
/** Drivers take a corner harder than a bend of the road, in m/s², and no slower than this. */
const [SIDEWAYS, SLOWEST_MPS] = [3.4, 5.5];

/** A street that joins another beside it is left where it comes this close to the other's lanes, if the two are nearly parallel there. */
const [BESIDE_LANES, NEARLY_PARALLEL, LOOKS_BACK_M] = [0.95, 0.3, 90];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const between = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Sample `k` of a track. Its timetable stops up to a step short of where the street ends, which comes after the last one. */
const spotOf = ({ samples, count, last }, k) => (k < count ? [samples[k * SAMPLE + X], samples[k * SAMPLE + Y]] : last);

/** The heading of a track around sample `k`. */
function headingAt({ samples, count }, k) {
  const [a, b] = [Math.max(0, k - 1) * SAMPLE, Math.min(count - 1, k + 1) * SAMPLE];
  return Math.atan2(samples[b + Y] - samples[a + Y], samples[b + X] - samples[a + X]);
}

/**
 * The places in the box `area` where a track starts, ends or changes how much traffic it carries, each with every track that comes by:
 * { id, chance, members: [{ track, s, kind, before, after, into, out }] }, where `s` is in metres, `kind` is 'start', 'end' or
 * 'pass', `before` and `after` are vehicles a day, and `into` and `out` are headings on the two sides.
 */
export function junctionsOf(tracks, shapeOf, [west, south, east, north] = [-Infinity, -Infinity, Infinity, Infinity]) {
  const cells = new Map();
  const key = (x, y) => Math.floor(x / CELL_M) * 1e6 + Math.floor(y / CELL_M);
  const spots = [];
  const isIn = (x, y) => x >= west && x <= east && y >= south && y <= north;
  for (const track of tracks) {
    const { samples, count, step, box, last: end } = track;
    if (box[0] > east || box[2] < west || box[1] > north || box[3] < south) continue;
    for (let k = 0; k < count; k += 1) {
      const [x, y] = spotOf(track, k);
      if (!isIn(x, y)) continue;
      const next = spotOf(track, k + 1);
      const [dx, dy] = [next[0] - x, next[1] - y];
      const parts = Math.max(1, Math.ceil(Math.hypot(dx, dy) / CELL_M));
      let last = null;
      for (let part = 0; part <= parts; part += 1) {
        const cell = key(x + (dx * part) / parts, y + (dy * part) / parts);
        if (cell === last) continue;
        last = cell;
        if (!cells.has(cell)) cells.set(cell, []);
        cells.get(cell).push(track, k);
      }
    }
    const changes = track.runs.slice(0, -1).map(({ until }) => until / step).filter((k) => k > 1 && k < count - 2);
    if (isIn(end[0], end[1])) spots.push([end[0], end[1]]);
    for (const place of [0, ...changes]) {
      const k = Math.min(count - 2, Math.floor(place));
      const share = place - k;
      const value = (axis) => samples[k * SAMPLE + axis] + (samples[(k + 1) * SAMPLE + axis] - samples[k * SAMPLE + axis]) * share;
      if (isIn(value(X), value(Y))) spots.push([value(X), value(Y)]);
    }
  }

  function memberAt(track, k, x, y) {
    const { samples, count } = track;
    const { along } = shapeOf(track);
    const [[ax, ay], next] = [spotOf(track, k), spotOf(track, k + 1)];
    const [dx, dy] = [next[0] - ax, next[1] - ay];
    const last = spotOf(track, count - 1);
    const beyond = Math.hypot(track.last[0] - last[0], track.last[1] - last[1]);
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const s = along[k] + (k < count - 1 ? along[k + 1] - along[k] : beyond) * t;
    const left = along[count - 1] + beyond - s;
    const [back, on] = [Math.max(0, k - 1), Math.min(count - 1, k + 2)];
    return {
      track, s, away: Math.hypot(ax + dx * t - x, ay + dy * t - y),
      kind: s < MEETS_M ? 'start' : left < MEETS_M ? 'end' : 'pass',
      before: samples[back * SAMPLE + FIRST], after: samples[on * SAMPLE + FIRST],
      into: headingAt(track, back), out: headingAt(track, on),
    };
  }

  const taken = new Map();
  const junctions = [];
  for (const [x, y] of spots) {
    const cell = key(x, y);
    if ((taken.get(cell) ?? []).some(([ox, oy]) => Math.hypot(ox - x, oy - y) < MEETS_M)) continue;
    const nearest = new Map();
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        const there = cell + i * 1e6 + j;
        if (!taken.has(there)) taken.set(there, []);
        taken.get(there).push([x, y]);
        const found = cells.get(there) ?? [];
        for (let at = 0; at < found.length; at += 2) {
          const member = memberAt(found[at], found[at + 1], x, y);
          if (member.away < MEETS_M && !(nearest.get(member.track)?.away <= member.away)) nearest.set(member.track, member);
        }
      }
    }
    if (nearest.size > 1) junctions.push({ id: `${Math.round(x)} ${Math.round(y)}`, chance: Math.abs(Math.sin(x * 12.9898 + y * 78.233)), members: [...nearest.values()] });
  }
  return junctions;
}

/** By track, where cars may leave it, in the order they come to them: { junction, from, ways: [turn] }. */
export function exitsOf(junctions, shapeOf) {
  const exits = new Map();
  for (const junction of junctions) {
    for (const from of junction.members) {
      if (from.kind === 'start') continue;
      const ways = junction.members.map((to) => wayFrom(junction, from, to, shapeOf)).filter(Boolean);
      if (!ways.length) continue;
      if (!exits.has(from.track)) exits.set(from.track, []);
      exits.get(from.track).push({ junction, from, ways });
    }
  }
  for (const list of exits.values()) list.sort((a, b) => a.from.s - b.from.s);
  return exits;
}

/**
 * Where a street that ends on another one, such as a slip road, comes alongside its lanes: { begins, ends, beside }, or
 * null if it does not. `beside` counts in lanes of that street, and is outside those it has.
 */
function mergeOf(from, to, a, b) {
  const [own, other] = [from.track, to.track];
  for (let k = own.count - 1; k > 0 && from.s - a.along[k] < LOOKS_BACK_M; k -= 1) {
    const [x, y] = spotOf(own, k);
    let near = null;
    for (let j = 0; j < other.count - 1; j += 1) {
      if (Math.abs(b.along[j] - to.s) > 2 * LOOKS_BACK_M) continue;
      const [[px, py], [qx, qy]] = [spotOf(other, j), spotOf(other, j + 1)];
      const long = Math.hypot(qx - px, qy - py) || 1;
      const t = clamp(((x - px) * (qx - px) + (y - py) * (qy - py)) / long ** 2, 0, 1);
      const away = Math.hypot(px + (qx - px) * t - x, py + (qy - py) * t - y);
      if (!near || away < near.away) near = { away, j, s: b.along[j] + long * t, left: ((qx - px) * (y - py) - (qy - py) * (x - px)) / long };
    }
    if (!near) return null;
    const beside = (near.left - other.samples[near.j * SAMPLE + SIDE]) / LANE_M;
    if (beside > -BESIDE_LANES && beside < b.lanes[near.j] - 1 + BESIDE_LANES) continue;
    return Math.abs(between(headingAt(own, k), headingAt(other, near.j))) < NEARLY_PARALLEL && a.along[k] > 1 ? { begins: a.along[k], ends: near.s, beside } : null;
  }
  return null;
}

/** The turn from one member of a junction into another, or null: who has to be let by, and where it begins and ends. */
function wayFrom({ members }, from, to, shapeOf) {
  if (to === from || to.kind === 'end') return null;
  const [a, b] = [shapeOf(from.track), shapeOf(to.track)];
  if (b.along[to.track.count - 1] - to.s < ROOM_M) return null;
  const angle = between(from.into, to.out);
  if (Math.abs(angle) > SHARPEST) return null;
  const merge = from.kind === 'end' && to.kind === 'pass' && Math.abs(angle) < STRAIGHT ? mergeOf(from, to, a, b) : null;
  if (merge) return { to, hasLight: false, angle, others: [], ...merge };
  const light = a.lights.findLast(({ at }) => at <= from.s + 1 && at > from.s - ROADSIDE_LIGHT_M);
  const width = (member, { lanes }) => LANE_M * lanes[Math.min(lanes.length - 1, Math.max(0, lanes.length >> 1))] + Math.abs(member.track.samples[SIDE]);
  const corner = CORNER_M + Math.max(width(from, a), width(to, b)) / 2;
  const begins = Math.max(0.5, Math.min(a.along[from.track.count - 1] - 1, from.s - Math.max(SHORTEST_CORNER_M, light ? Math.min(corner, from.s - light.at + 2) : corner)));
  const crossed = angle > -STRAIGHT && angle < STRAIGHT ? 'side' : angle < 0 ? 'all' : 'none';
  const others = crossed === 'none' ? [] : members.filter((other) => {
    if (other === from || other === to || other.kind === 'start') return false;
    const facing = Math.abs(between(from.into, other.into));
    if (facing < STRAIGHT) return false;
    return light ? crossed === 'all' && facing > SHARPEST : crossed === 'all' || facing < SHARPEST;
  });
  return { to, hasLight: Boolean(light), begins, ends: to.s + corner, angle, others };
}

/** A curve between two poses { x, y, z, east, north }, close to part of a circle, and how fast it may be taken. */
export function curveOf(a, b) {
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.abs(between(Math.atan2(a.north, a.east), Math.atan2(b.north, b.east)));
  const handle = chord / (3 * Math.cos(angle / 4) ** 2);
  const [p1, p2] = [[a.x + a.east * handle, a.y + a.north * handle], [b.x - b.east * handle, b.y - b.north * handle]];
  const at = (t) => {
    const u = 1 - t;
    const mix = (p, q, r, s) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s;
    const turn = (p, q, r, s) => u * u * (q - p) + 2 * u * t * (r - q) + t * t * (s - r);
    const [east, north] = [turn(a.x, p1[0], p2[0], b.x), turn(a.y, p1[1], p2[1], b.y)];
    const way = Math.hypot(east, north) || 1;
    return { x: mix(a.x, p1[0], p2[0], b.x), y: mix(a.y, p1[1], p2[1], b.y), z: a.z + (b.z - a.z) * t, east: east / way, north: north / way };
  };
  let length = 0;
  for (let i = 1, last = at(0); i <= 8; i += 1) {
    const next = at(i / 8);
    length += Math.hypot(next.x - last.x, next.y - last.y);
    last = next;
  }
  return { at, length, speed: angle < 0.05 ? Infinity : Math.max(SLOWEST_MPS, Math.sqrt((SIDEWAYS * length) / angle)) };
}
