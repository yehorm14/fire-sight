/**
 * Has the people who are close enough to have a shape wait at the kerb before they cross a road with traffic, until
 * there is a gap or the cars stand at a red light. The timetable says where everybody would be; whoever waits falls
 * behind it by a `lag`, and then walks a little faster until that is gone. Drivers brake for those already in the road.
 */
import { LANE_M, leftOf } from './place';
import { SAMPLE, SIDE, X, Y } from './tracks';

const WALK_MPS = 1.33;
const KERB_M = 0.6;
/** Lines that cross at a flatter angle than this run along the road, and nobody walks over one as fast as this, in m/s. */
const [ACROSS, TOO_FAST_MPS] = [0.5, 20];
/** Crossings of one line this close together, such as the two sides of a road, are one, in seconds of walking. */
const SAME_S = 3;
/** Nobody is further from a crossing than this, for being off the line, when they come to its kerb. */
const ABOUT_S = 16;
const NEEDS_MORE_S = 0.8;
/** Whoever has waited this long steps out before a car that can stop well, and after twice as long before one that has to brake firmly. */
const [STEPS_OUT_AFTER_S, STOPS_WELL, STOPS_FIRMLY] = [20, 2.5, 3.5];
const [STANDS, BODY_M, LOOKS_M] = [0.5, 0.7, 25];
const CATCHES_UP = 0.15;
const NEW_TRACKS_A_STEP = 2;
/** The pieces of a line are looked up by squares of this size, in metres. */
const CELL_M = 40;

const wrap = (value, size) => ((value % size) + size) % size;

/** Calls `each` with the name of every square that the piece from (px, py) to (qx, qy) may touch. */
function squares(px, py, qx, qy, each) {
  for (let x = Math.floor(Math.min(px, qx) / CELL_M); x <= Math.floor(Math.max(px, qx) / CELL_M); x += 1) {
    for (let y = Math.floor(Math.min(py, qy) / CELL_M); y <= Math.floor(Math.max(py, qy) / CELL_M); y += 1) each(x * 65536 + y);
  }
}

/** Which pieces of a line are in each square. */
function piecesOf({ samples, count }) {
  const pieces = new Map();
  for (let j = 0; j < count - 1; j += 1) {
    const at = j * SAMPLE;
    squares(samples[at + X], samples[at + Y], samples[at + SAMPLE + X], samples[at + SAMPLE + Y], (name) => {
      if (!pieces.has(name)) pieces.set(name, []);
      pieces.get(name).push(j);
    });
  }
  return pieces;
}

/** Where a line of walkers crosses the roads of `drivings`: { from, to, roads: [{ driving, track, s, along }] } in seconds of its timetable for those on the line. */
export function crossingsOf(walk, frame, drivings) {
  const found = [];
  const pieces = piecesOf(walk);
  for (const driving of drivings) {
    const other = driving.fleet.frame;
    const scale = other.metre / frame.metre;
    const [moveX, moveY] = [(other.x - frame.x) / frame.metre, (frame.y - other.y) / frame.metre];
    for (const track of driving.fleet.tracks) {
      const box = [track.box[0] * scale + moveX, track.box[1] * scale + moveY, track.box[2] * scale + moveX, track.box[3] * scale + moveY];
      if (track.road === 'motorway' || box[0] > walk.box[2] || box[2] < walk.box[0] || box[1] > walk.box[3] || box[3] < walk.box[1]) continue;
      const { along, limit, lanes } = driving.shapeOf(track);
      for (let k = 0; k < track.count - 1; k += 1) {
        const at = k * SAMPLE;
        const [px, py] = [track.samples[at + X] * scale + moveX, track.samples[at + Y] * scale + moveY];
        const [qx, qy] = [track.samples[at + SAMPLE + X] * scale + moveX, track.samples[at + SAMPLE + Y] * scale + moveY];
        if (Math.max(px, qx) < walk.box[0] || Math.min(px, qx) > walk.box[2] || Math.max(py, qy) < walk.box[1] || Math.min(py, qy) > walk.box[3]) continue;
        if (limit[k] >= TOO_FAST_MPS) continue;
        const close = new Set();
        squares(px, py, qx, qy, (name) => pieces.get(name)?.forEach((j) => close.add(j)));
        for (const j of close) {
          const on = j * SAMPLE;
          const [ax, ay] = [walk.samples[on + X], walk.samples[on + Y]];
          const [bx, by] = [walk.samples[on + SAMPLE + X] - ax, walk.samples[on + SAMPLE + Y] - ay];
          const cross = bx * (qy - py) - by * (qx - px);
          const sine = Math.abs(cross) / (Math.hypot(bx, by) * Math.hypot(qx - px, qy - py) || 1);
          if (sine < ACROSS) continue;
          const u = ((px - ax) * (qy - py) - (py - ay) * (qx - px)) / cross;
          const v = ((px - ax) * by - (py - ay) * bx) / cross;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          const middle = (j + u) * walk.step;
          const half = (Math.abs(track.samples[at + SIDE]) + (lanes[k] * LANE_M) / 2 + KERB_M) / sine / WALK_MPS;
          /** Somebody who walks a metre to the left of the line comes to the road this much `later`, and this far `along` it. */
          const signed = Math.sign(cross) * sine;
          const later = (bx * (qx - px) + by * (qy - py)) / (Math.hypot(bx, by) * Math.hypot(qx - px, qy - py)) / signed / WALK_MPS;
          const road = { driving, track, s: along[k] + (along[k + 1] - along[k]) * v, along: 1 / signed, later, from: middle - half, to: middle + half };
          found.push({ from: road.from, to: road.to, roads: [road] });
        }
      }
    }
  }
  found.sort((a, b) => a.from - b.from);
  const joined = [];
  for (const next of found) {
    const last = joined.at(-1);
    if (last && next.from < last.to + SAME_S) {
      last.to = Math.max(last.to, next.to);
      last.roads.push(...next.roads);
    } else joined.push(next);
  }
  return joined;
}

/** The first of the crossings, which are in order, that is not over before `seconds`. */
function firstAfter(list, seconds) {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle].to < seconds) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function createCrossing(fleet) {
  const { tracks, phase, rank, side, pace } = fleet;
  const lag = new Float32Array(fleet.size);
  const waited = new Float32Array(fleet.size);
  const crossings = new Map();
  let among = [];
  let walked = false;

  /** Whether nobody drives through where walker `i` crosses before they are over. `haste` is how much faster than the cars people move. */
  function isClear(crossing, i, takes, left, haste) {
    return crossing.roads.every(({ driving, track, s, along }) => {
      const at = s + left * along;
      return !driving.on(track).some((car) => {
        if (!car.wanted) return false;
        const free = at - car.s - car.length / 2;
        if (free < -car.length - BODY_M) return false;
        if (free < BODY_M) return true;
        if (car.minds) return free < LOOKS_M;
        if (car.v < STANDS) return false;
        if (waited[i] > 2 * STEPS_OUT_AFTER_S) return free < car.v ** 2 / (2 * STOPS_FIRMLY) + BODY_M;
        if (waited[i] > STEPS_OUT_AFTER_S) return free < car.v ** 2 / (2 * STOPS_WELL) + car.v;
        return free / car.v < takes / haste + NEEDS_MORE_S;
      });
    });
  }

  return {
    lag,
    waits: (i) => waited[i] > 0,
    /** Walks on by `seconds` to `time`, in the box `near`, past the cars of `drivings`, and tells those who is in the road. */
    run({ time, seconds, near, rates, drivings, haste }) {
      walked = true;
      if (drivings.length !== among.length || drivings.some((driving, i) => driving !== among[i])) {
        among = drivings;
        crossings.clear();
      }
      let spare = NEW_TRACKS_A_STEP;
      for (const track of tracks) {
        const { box, from, movers, full, samples, step, count } = track;
        if (box[0] > near[2] || box[2] < near[0] || box[1] > near[3] || box[3] < near[1]) continue;
        if (!crossings.has(track)) {
          if (!spare) continue;
          spare -= 1;
          crossings.set(track, crossingsOf(track, fleet.frame, drivings));
        }
        const list = crossings.get(track);
        if (!list.length) {
          for (let i = from; i < from + movers; i += 1) lag[i] -= Math.min(lag[i], seconds * pace[i] * CATCHES_UP);
          continue;
        }
        const [a, b, c] = rates(track.road);
        const busiest = (track.first * a + track.second * b + track.third * c) / full;
        for (let i = from; i < from + movers; i += 1) {
          if (rank[i] >= busiest) continue;
          const way = side[i] > 0 ? 1 : -1;
          const steps = seconds * pace[i];
          const caught = Math.min(lag[i], steps * CATCHES_UP);
          const was = wrap(phase[i] + way * ((time - seconds) * pace[i] - lag[i]), track.seconds);
          const now = was + way * (steps + caught);
          const back = 0.3 + wrap(phase[i] * 7.3, 1);
          let held = false;
          for (let at = firstAfter(list, now - ABOUT_S); at < list.length && list[at].from <= now + ABOUT_S; at += 1) {
            const crossing = list[at];
            const left = way * leftOf(fleet, samples.subarray(Math.min(count - 1, Math.max(0, Math.round((way > 0 ? crossing.from : crossing.to) / step))) * SAMPLE), i, way);
            const first = Math.min(...crossing.roads.map((road) => road.from + left * road.later));
            const last = Math.max(...crossing.roads.map((road) => road.to + left * road.later));
            const [kerb, far] = way > 0 ? [first - back, last] : [last + back, first];
            if ((now - kerb) * way < 0 || (was - far) * way > 0) continue;
            if ((was - kerb) * way <= 1e-3 && !isClear(crossing, i, last - first, left, haste)) {
              lag[i] += steps - Math.max(0, (kerb - was) * way);
              waited[i] += seconds / haste;
              held = true;
              break;
            }
            for (const { driving, track: road, s, along } of crossing.roads) driving.mind(road, s + left * along);
          }
          if (held) continue;
          waited[i] = 0;
          lag[i] -= caught;
        }
      }
    },
    forget() {
      if (!walked) return;
      walked = false;
      lag.fill(0);
      waited.fill(0);
    },
  };
}
