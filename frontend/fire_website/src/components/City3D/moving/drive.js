/**
 * Drives the cars that are close enough to have a shape: they speed up, keep their distance, slow down for bends,
 * and queue at red lights, and buses wait at their stops. The timetable in tracks.js says which car comes to a road
 * and when, so as many pass as it says; from there on each one follows the car ahead (the Intelligent Driver Model of
 * Treiber, Hennecke and Helbing, 2000). Where its road ends or carries fewer on, a car turns into another one (turns.js)
 * and lets those with the right of way go first. Only the stretch of each road around the view is driven.
 */
import { WALK_MPS, crossingsOf } from './crossing';
import { LANE_M, onScreen, smooth } from './place';
import { FIRST, SAMPLE, SIDE, X, Y, Z } from './tracks';
import { ROADSIDE_LIGHT_M, curveOf, exitsOf, junctionsOf } from './turns';

/** By sort: metres long, and how hard it speeds up in m/s². */
const LENGTH = [4.1, 4.65, 4.5, 5.4, 8.3, 10.8];
const PULLS = [2.2, 2.2, 2.1, 1.7, 1, 1.2];
const BUS = 5;
const [BRAKES, BRAKES_HARDEST, GAP_M, GAP_S] = [2, 6, 1.8, 0.9];
/** The most a car is pushed sideways in a bend, and how it slows towards one, in m/s². */
const [SIDEWAYS, SLOWS] = [2.2, 1.5];
const SLOWEST_BEND = 5;
/** Lines of streets end where cars turn off, so they do that slowly. Slip roads and motorways are faster than this. */
const [TURNS_AT, STREET_MPS] = [6, 14];
/** Too late to stop for a light that has just turned red, in m/s². */
const TOO_LATE = 3.5;
const REACH_M = 350;
/** Junctions are looked for this much further out, so that a small move of the map needs no new search. */
const KNOWN_BEYOND_M = 600;
const WARM_UP_S = 100;
const [LONGEST_S, WARM_UP_STEP_S] = [0.25, 0.5];
const NEW_ROADS_A_FRAME = 3;
const [APPEARS_S, CHANGES_LANE_S, END_M] = [0.8, 2.5, 10];
/** How far ahead a car makes up its mind to turn, and how early it may take the place of one that is due. */
const [DECIDES_M, EARLY_S, SOON_S] = [70, 90, 20];
/** Lights this soon after a turn are those of the junction that the car has just passed at green. */
const SAME_LIGHTS_M = 25;
/** With a green light a turning car only minds those in its way that are slower than this, in m/s. */
const CREEPS = 1;
/** Elsewhere it leaves this many seconds before the next one comes. After a while it takes any gap, and then gives up. */
const [LEAVES_S, ANY_GAP_AFTER_S, GIVES_UP_AFTER_S] = [2, 8, 20];
const QUEUE_M = 40;
/**
 * Where two streets cross, a driver waits while somebody is on the other one there, or can no longer stop before it. Without a light, the driver on the
 * quieter street also lets those by who come within a few seconds. After a while a driver goes anyway, or a jam could last for ever.
 */
const [SEES_CROSSING_M, HALF_CAR_M, COMES_SOON_S, WAITS_AT_MOST_S] = [40, 1.6, 2.5, 12];
/** Cars on a turn are not on any street, so others look for their bodies, this far ahead and this far to each side. */
const [SEES_TURNING_M, HALF_LANE_M] = [16, 1.9];
/** A driver stops this far from somebody who is in the road. */
const KEEPS_OFF_M = 2;
/**
 * Where as many turn into a road as turn off it, those who come take the places of those who left. The counts do not
 * always match, so once this many places are free only this share of the cars that could turn off still do.
 */
const [MOST_AWAY, STILL_LEAVE] = [2, 0.35];
/** So many more than its timetable says may turn into a road. For each, one fewer then sets off at its beginning. */
const MOST_OVER = 6;
/** How far a car drives on to the next junction where its road carries fewer, instead of leaving it between two. */
const ON_TO_NEXT_M = 300;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const wrap = (value, size) => ((value % size) + size) % size;

/** A track in metres: how far along each sample is, how fast to go there, and where to stop. */
export function roadOf({ samples, count, step, runs, lights, stops }) {
  const along = new Float64Array(count);
  const limit = new Float32Array(count);
  const lanes = new Uint8Array(count);
  for (let k = 1; k < count; k += 1) {
    along[k] = along[k - 1] + Math.hypot(samples[k * SAMPLE] - samples[(k - 1) * SAMPLE], samples[k * SAMPLE + 1] - samples[(k - 1) * SAMPLE + 1]);
  }
  let run = 0;
  for (let k = 0; k < count; k += 1) {
    while (k * step >= runs[run].until && run + 1 < runs.length) run += 1;
    lanes[k] = runs[run].lanes;
    limit[k] = runs[run].speed;
    if (k === 0 || k === count - 1) {
      if (limit[k] < STREET_MPS) limit[k] = Math.min(limit[k], TURNS_AT);
      continue;
    }
    const at = k * SAMPLE;
    const [ax, ay] = [samples[at] - samples[at - SAMPLE], samples[at + 1] - samples[at - SAMPLE + 1]];
    const [bx, by] = [samples[at + SAMPLE] - samples[at], samples[at + SAMPLE + 1] - samples[at + 1]];
    const bend = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    const reach = (along[k + 1] - along[k - 1]) / 2;
    if (bend > 0.02) limit[k] = Math.min(limit[k], Math.max(SLOWEST_BEND, Math.sqrt((SIDEWAYS * reach) / bend)));
  }
  for (let k = count - 2; k >= 0; k -= 1) limit[k] = Math.min(limit[k], Math.sqrt(limit[k + 1] ** 2 + 2 * SLOWS * (along[k + 1] - along[k])));
  const metres = (seconds) => {
    const place = clamp(seconds / step, 0, count - 1.001);
    const k = Math.floor(place);
    return along[k] + (along[k + 1] - along[k]) * (place - k);
  };
  return {
    along, limit, lanes, metres,
    lights: lights.map(({ at, from, green }) => ({ at: metres(at), from, green })),
    stops: stops.map(metres),
  };
}

export function createDriving(fleet) {
  const { tracks, phase, rank, side, sort, tint, cycle } = fleet;
  const shapes = new Map();
  const driven = new Map();
  const away = new Map();
  let exits = null;
  let known = null;
  let inTheRoad = new Map();
  const met = new Map();
  let turning = [];
  let box = null;

  const shapeOf = (track) => {
    if (!shapes.has(track)) shapes.set(track, roadOf(track));
    return shapes.get(track);
  };
  const isRed = ({ from, green }, time) => wrap(time - from, cycle) >= green;

  /** The seconds of a track's timetable that run past the view, or null. */
  function stretch({ box: [left, bottom, right, top], samples, count, step }, near) {
    const [west, south, east, north] = [near[0] - REACH_M, near[1] - REACH_M, near[2] + REACH_M, near[3] + REACH_M];
    if (left > east || right < west || bottom > north || top < south) return null;
    let [first, last] = [-1, -1];
    for (let k = 0; k < count; k += 1) {
      const [x, y] = [samples[k * SAMPLE + X], samples[k * SAMPLE + Y]];
      if (x >= west && x <= east && y >= south && y <= north) {
        if (first < 0) first = k;
        last = k;
      }
    }
    return first < 0 ? null : [Math.max(0, first - 1) * step, Math.min(count - 1, last + 1) * step];
  }

  function carAt(track, i, seconds) {
    const road = shapeOf(track);
    const k = clamp(Math.floor(seconds / track.step), 0, track.count - 2);
    const s = road.metres(seconds);
    const lane = Math.min(side[i], road.lanes[k] - 1);
    const car = { i, s, k, v: road.limit[k], lane, length: LENGTH[sort[i]], light: 0, stop: 0, wait: -1, seen: 0, brake: 0, room: 1, wanted: true, look: i, turn: null, asked: -1, waited: 0, curve: null, rest: 0, keep: 0, arrived: false, minds: false, held: 0 };
    while (car.stop < road.stops.length && road.stops[car.stop] < s + car.length) car.stop += 1;
    return car;
  }

  /** Puts cars where the timetable has them between two of its seconds. */
  function fill(track, state, from, to, time) {
    for (let i = track.from; i < track.from + track.movers; i += 1) {
      const at = wrap(phase[i] + time, track.seconds);
      if (at >= from && at < to) state.cars.push(carAt(track, i, at));
    }
    state.cars.sort((a, b) => b.s - a.s);
  }

  /** Slows for `ahead`, { gap in metres, v }, on top of what the road allows. */
  const pull = (car, allowed, gap, v) => {
    const best = PULLS[sort[car.look]];
    const free = car.v <= allowed ? best * (1 - (car.v / allowed) ** 4) : -Math.min(BRAKES * 1.2, (car.v - allowed) * 1.5);
    if (gap === Infinity) return free;
    const wish = GAP_M + Math.max(0, car.v * GAP_S + (car.v * (car.v - v)) / (2 * Math.sqrt(best * BRAKES)));
    return Math.max(-BRAKES_HARDEST, Math.min(free, best) - best * (wish / Math.max(0.3, gap)) ** 2);
  };

  /** Where a car on `track` is, `s` metres along it and at sample `k`, and which way it faces. */
  function poseAt(track, s, k, lane) {
    const { samples, count } = track;
    const { along } = shapeOf(track);
    const t = clamp((s - along[k]) / (along[k + 1] - along[k] || 1), 0, 1);
    const at = k * SAMPLE;
    const [back, on] = [Math.max(0, k - 1) * SAMPLE, Math.min(count - 1, k + 2) * SAMPLE];
    /** A smooth curve through the samples (Catmull and Rom), so that a car turns instead of jerking round. */
    const [w0, w1, w2, w3] = [t * (-0.5 + t * (1 - 0.5 * t)), 1 + t * t * (1.5 * t - 2.5), t * (0.5 + t * (2 - 1.5 * t)), t * t * (0.5 * t - 0.5)];
    const [d0, d1, d2, d3] = [-0.5 + t * (2 - 1.5 * t), t * (4.5 * t - 5), 0.5 + t * (4 - 4.5 * t), t * (1.5 * t - 1)];
    const curve = (axis, p0, p1, p2, p3) => samples[back + axis] * p0 + samples[at + axis] * p1 + samples[at + SAMPLE + axis] * p2 + samples[on + axis] * p3;
    let east = curve(X, d0, d1, d2, d3);
    let north = curve(Y, d0, d1, d2, d3);
    const way = Math.hypot(east, north) || 1;
    [east, north] = [east / way, north / way];
    const level = (axis) => samples[at + axis] + (samples[at + SAMPLE + axis] - samples[at + axis]) * t;
    const off = level(SIDE) + lane * LANE_M;
    return { x: curve(X, w0, w1, w2, w3) - north * off, y: curve(Y, w0, w1, w2, w3) + east * off, z: level(Z), east, north };
  }
  const sampleAt = ({ count }, { along }, s) => {
    let [low, high] = [0, count - 2];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (along[middle] <= s) low = middle;
      else high = middle - 1;
    }
    return low;
  };

  const placesAway = (track, { id }) => {
    const name = `${track.from} ${id}`;
    if (!away.has(name)) away.set(name, []);
    return away.get(name);
  };

  /** The next car that is due to come onto the track of `to` at that junction within `soon` seconds, taken off its list, or -1. */
  function takeDue({ track, kind, s, before, after }, state, time, soon, rates) {
    const [a] = rates(track.road);
    if (kind === 'start') {
      if (state.from > 0) return -1;
      const share = (track.samples[FIRST] * a) / track.full;
      const late = state.waiting.findIndex((i) => rank[i] < share);
      if (late >= 0) return state.waiting.splice(late, 1)[0];
      let [best, least] = [-1, soon];
      for (let i = track.from; i < track.from + track.movers; i += 1) {
        const due = track.seconds - wrap(phase[i] + time, track.seconds);
        if (due < least && rank[i] < share && !state.taken.has(i)) [best, least] = [i, due];
      }
      if (best >= 0) state.taken.add(best);
      return best;
    }
    if (after <= before) return -1;
    const [low, high] = [before, after].map((flow) => (flow * a) / track.full);
    const at = state.cars.findIndex((car) => !car.wanted && car.s < s && s - car.s < soon * 10 && rank[car.i] >= low && rank[car.i] < high);
    return at < 0 ? -1 : state.cars.splice(at, 1)[0].i;
  }

  /** The place of any car that the track of `to` has there at this hour, for one more than its timetable says, or -1. */
  function extra({ track, after }, state, car, rates) {
    if (state.over >= MOST_OVER) return -1;
    const [a] = rates(track.road);
    const first = Math.floor(tint[car.look] * track.movers);
    for (let at = 0; at < track.movers; at += 1) {
      const i = track.from + ((first + at) % track.movers);
      if (rank[i] < (after * a) / track.full) {
        state.over += 1;
        return i;
      }
    }
    return -1;
  }

  /** Whether a queue stands where a turn comes out. */
  const isFull = ({ cars }, s) => cars.filter((car) => car.wanted && car.v < CREEPS && car.s > s - END_M && car.s < s + QUEUE_M).length >= 3;

  /** Whether `car` leaves its road at `exit`, and if so for where: { way, i } with the place it takes there. */
  function choose(car, track, exit, time, rates) {
    const { from, junction, ways } = exit;
    const [a] = rates(track.road);
    const leaves = from.kind === 'end' || rank[car.i] >= (from.after * a) / track.full;
    const first = Math.floor(tint[car.look] * 997) % ways.length;
    const spare = leaves ? null : placesAway(track, junction);
    if (spare && (sort[car.look] === BUS || (spare.length >= MOST_AWAY && (tint[car.look] * 31 + junction.chance) % 1 > STILL_LEAVE))) return null;
    for (let at = 0; at < ways.length; at += 1) {
      const way = ways[(first + at) % ways.length];
      const { to } = way;
      const state = driven.get(to.track);
      if (!state) continue;
      const road = shapeOf(to.track);
      if (road.metres(state.from) > Math.max(0, way.ends - END_M) || road.metres(state.to) < way.ends + END_M) continue;
      if (isFull(state, way.ends)) continue;
      let i = takeDue(to, state, time, leaves ? EARLY_S : SOON_S, rates);
      if (i < 0 && leaves && to.kind === 'pass') i = placesAway(to.track, junction).pop() ?? extra(to, state, car, rates);
      if (i < 0) continue;
      if (spare && spare.length < MOST_AWAY) spare.push(car.i);
      const own = shapeOf(track);
      if (way.beside !== undefined) {
        const lane = way.beside + track.samples[sampleAt(track, own, way.begins) * SAMPLE + SIDE] / LANE_M + car.lane;
        return { way, i, lane, curve: { length: 0, speed: Infinity } };
      }
      const lane = Math.min(Math.round(car.lane), road.lanes[sampleAt(to.track, road, way.ends)] - 1);
      const curve = curveOf(poseAt(track, way.begins, sampleAt(track, own, way.begins), Math.round(car.lane)), poseAt(to.track, way.ends, sampleAt(to.track, road, way.ends), lane));
      return { way, i, lane, curve };
    }
    return null;
  }

  /** The streets that cross `track`: { s, track, at, turn, slant, waits }, with the place on both and how that shifts for each metre to the left. */
  function crossesOf(track) {
    if (!met.has(track)) {
      const road = shapeOf(track);
      const lit = (shape, s) => shape.lights.some(({ at }) => Math.abs(at - s) < ROADSIDE_LIGHT_M);
      met.set(track, track.motorway ? [] : crossingsOf(track, fleet.frame, [{ fleet, shapeOf }]).flatMap(({ roads }) => roads)
        .filter(({ track: other }) => other !== track && !other.motorway)
        .map(({ track: other, s: at, along, later, from, to }) => {
          const s = road.metres((from + to) / 2);
          const light = lit(road, s) || lit(shapeOf(other), at);
          return { s, track: other, at, turn: along, slant: later * WALK_MPS, waits: !light && (track.full < other.full || (track.full === other.full && track.from > other.from)) };
        })
        .sort((a, b) => a.s - b.s));
    }
    return met.get(track);
  }

  /** The free metres before a street that crosses, if a driver has to wait there, or else Infinity. */
  function crossingAhead(car, track) {
    const front = car.s + car.length / 2;
    const own = track.samples[car.k * SAMPLE + SIDE] + car.lane * LANE_M;
    let free = Infinity;
    /** Whoever still stands has not set off, even if the stop line is a little too close, and lets those by who move. */
    const entered = car.v < CREEPS ? -2 * HALF_CAR_M : 0;
    for (const { s, track: other, at, turn, slant, waits } of crossesOf(track)) {
      if (s < car.s - 10) continue;
      if (s > front + SEES_CROSSING_M) break;
      for (const comes of driven.get(other)?.cars ?? []) {
        if (!comes.wanted || comes.curve) continue;
        const off = other.samples[comes.k * SAMPLE + SIDE] + comes.lane * LANE_M;
        const before = s + own * slant - off * turn - front - HALF_CAR_M * Math.abs(turn);
        const left = at + own * turn - off * slant - comes.s;
        const body = comes.length / 2 + HALF_CAR_M * Math.abs(turn);
        const isThere = left > -body && left < body + comes.v ** 2 / (2 * TOO_LATE);
        if (before > (comes.v < CREEPS ? 0 : entered) && before < free && (isThere || (waits && left > 0 && comes.v > 1 && left / comes.v < COMES_SOON_S))) free = before;
      }
    }
    return free;
  }

  const poseOf = (car, track) => (car.curve ? car.curve.at(1 - car.rest / car.curve.length) : poseAt(track, car.s, car.k, car.lane));

  /** The free metres from a car to the body of another one in its way, or Infinity. */
  function freeTo(car, pose, other, there) {
    let free = Infinity;
    for (const part of [-0.45, 0, 0.45]) {
      const x = there.x + there.east * part * other.length - pose.x;
      const y = there.y + there.north * part * other.length - pose.y;
      const on = x * pose.east + y * pose.north;
      if (on > 0 && on < SEES_TURNING_M && Math.abs(y * pose.east - x * pose.north) < HALF_LANE_M) free = Math.min(free, on - car.length / 2);
    }
    return free;
  }

  /** The free metres to a car that is in the way while it or this one is on a turn. If each is in the way of the other, the nearer one goes. */
  function turningAhead(car, track) {
    let free = Infinity;
    const at = car.k * SAMPLE;
    let pose = null;
    for (const { car: other, pose: there } of turning) {
      if (other === car || !other.wanted) continue;
      if (!car.curve && Math.abs(track.samples[at + X] - there.x) + Math.abs(track.samples[at + Y] - there.y) > 3 * SEES_TURNING_M) continue;
      pose ??= poseOf(car, track);
      const own = freeTo(car, pose, other, there);
      if (own >= free) continue;
      const theirs = freeTo(other, there, car, pose);
      if (theirs === Infinity || theirs < own || (theirs === own && other.i < car.i)) free = own;
    }
    return free;
  }

  /** Whether a car may set off on its turn: nobody it has to let by is about to come through. */
  function isClear(car, { way, lane, curve }) {
    const patient = car.waited < ANY_GAP_AFTER_S;
    const takes = curve.length / Math.min(curve.speed, 5) + LEAVES_S;
    const comes = (other, s, reach) => {
      const left = s - other.s - other.length / 2;
      if (way.hasLight) return other.v < CREEPS && Math.abs(other.s - s) < (other.length + car.length) / 2;
      if (Math.abs(other.s - s) < (other.length + car.length) / 2 + reach) return true;
      return patient && left > 0 && other.v > 1 && left / other.v < takes;
    };
    const onto = driven.get(way.to.track);
    if (way.beside !== undefined) return !onto?.cars.some((other) => other.wanted && Math.abs(other.lane - lane) < 0.75 && Math.abs(other.s - way.ends) < (other.length + car.length) / 2 + 1);
    if (onto?.cars.some((other) => other.wanted && !other.curve && Math.abs(other.lane - lane) < 0.75 && comes(other, way.ends, 1.5))) return false;
    return way.others.every(({ track, s }) => !driven.get(track)?.cars.some((other) => other.wanted && !other.curve && !other.turn && comes(other, s, 1)));
  }

  /** Moves a car from its road onto the curve of its turn, which counts as the last metres before the place where that ends. */
  function setOff(car, state) {
    const { way, i, lane, curve } = car.turn;
    const { track } = way.to;
    const road = shapeOf(track);
    const onto = driven.get(track);
    if (!onto) return false;
    const next = { ...car, i, lane, turn: null, asked: -1, waited: 0, curve: curve.length ? curve : null, rest: curve.length, s: way.ends, k: sampleAt(track, road, way.ends), light: 0, stop: 0, wait: -1, keep: way.ends + 2 * END_M, arrived: true, held: 0 };
    while (next.light < road.lights.length && road.lights[next.light].at < next.s + SAME_LIGHTS_M) next.light += 1;
    while (next.stop < road.stops.length && road.stops[next.stop] < next.s + next.length) next.stop += 1;
    const at = onto.cars.findIndex((other) => other.s < next.s && !other.curve);
    onto.cars.splice(at < 0 ? onto.cars.length : at, 0, next);
    if (next.curve) state.gone.push({ car: next, s: car.s, lane: car.lane });
    return true;
  }

  /** The free metres between a car and the one ahead on the same track, either of which may still be on its curve. */
  const apart = (ahead, car) => (ahead.curve && car.curve ? car.rest - ahead.rest : ahead.s - car.s + car.rest) - (ahead.length + car.length) / 2;

  function advance(track, state, time, seconds, rates, alone = false) {
    const road = shapeOf(track);
    const { cars, waiting } = state;
    const [a] = rates(track.road);
    const start = road.metres(state.from);
    const end = road.metres(state.to);
    for (let i = track.from; i < track.from + track.movers; i += 1) {
      if (wrap(phase[i] + time - state.from, track.seconds) < seconds && !state.taken.delete(i)) waiting.push(i);
    }
    while (waiting.length) {
      if (state.over > 0 && rank[waiting[0]] < (track.samples[Math.min(track.count - 1, Math.floor(state.from / track.step)) * SAMPLE + FIRST] * a) / track.full) {
        state.over -= 1;
        waiting.shift();
        continue;
      }
      const car = carAt(track, waiting[0], state.from);
      const last = cars.findLast((other) => other.wanted && Math.abs(other.lane - car.lane) < 0.75);
      const gap = last ? last.s - start - (last.length + car.length) / 2 : Infinity;
      if (gap < GAP_M) break;
      car.v = Math.min(car.v, last && gap < 40 ? last.v + gap / 4 : car.v);
      cars.push(car);
      waiting.shift();
    }
    const ways = alone ? null : exits.get(track);
    state.gone = state.gone.filter(({ car, s }) => car.curve && s - road.along[track.count - 1] < 0 && car.curve.length - car.rest < car.length + GAP_M);
    const left = new Set();
    const people = inTheRoad.get(track) ?? [];
    for (let at = 0; at < cars.length; at += 1) {
      const car = cars[at];
      const { i, look, length } = car;
      const front = car.s + length / 2;
      let ahead = null;
      for (let j = at - 1; j >= 0 && !ahead; j -= 1) if (cars[j].wanted && Math.abs(cars[j].lane - car.lane) < 0.75) ahead = cars[j];
      let gap = ahead ? apart(ahead, car) : Infinity;
      for (const { car: other, s, lane } of state.gone) {
        const clear = s + other.curve.length - other.rest - car.s - (other.length + length) / 2;
        if (s > car.s && Math.abs(lane - car.lane) < 0.75 && clear < gap && !car.curve) [gap, ahead] = [clear, other];
      }
      const lane = car.lane + clamp(Math.min(side[i], road.lanes[car.k] - 1) - car.lane, -1, 1);
      const changes = Math.abs(lane - car.lane) > 0.01 && !car.curve;
      let beside = false;
      if (changes) {
        for (const other of cars) {
          if (other === car || !other.wanted || other.curve || Math.abs(other.lane - lane) >= 0.75 || Math.abs(other.lane - car.lane) < 0.25) continue;
          const free = Math.abs(other.s - car.s) - (other.length + length) / 2;
          if (free < Math.max(1, other.s < car.s ? 1.5 * (other.v - car.v) : 0)) beside = true;
          if (other.s > car.s && free < gap) [gap, ahead] = [Math.max(free, 0.8), other];
        }
      }
      const own = 0.92 + 0.16 * tint[look];
      let allowed = road.limit[car.k] + (road.limit[car.k + 1] - road.limit[car.k]) * clamp((car.s - road.along[car.k]) / (road.along[car.k + 1] - road.along[car.k] || 1), 0, 1);
      if (car.curve) allowed = Math.min(allowed, car.curve.speed);
      if (ways && car.wanted && !car.curve && !car.turn) {
        while (car.asked + 1 < ways.length && ways[car.asked + 1].from.s < car.s + 2) car.asked += 1;
        const exit = ways[car.asked + 1];
        if (exit && exit.from.s - car.s < DECIDES_M && exit.from.s - car.s > END_M) {
          car.turn = choose(car, track, exit, time, rates);
          car.asked += 1;
        }
      }
      const toTurn = car.turn ? car.turn.way.begins - car.s : Infinity;
      if (car.turn) allowed = Math.min(allowed, Math.sqrt(Math.min(car.turn.curve.speed, 30) ** 2 + 2 * SLOWS * Math.max(0, toTurn)));
      let change = pull(car, allowed * own, gap, ahead?.v ?? 0);
      if (toTurn < 30 && car.v ** 2 < 2 * TOO_LATE * Math.max(0.4, toTurn) && !isClear(car, car.turn)) {
        change = Math.min(change, pull(car, allowed * own, toTurn + 1.2, 0));
        if (car.v < 1) car.waited += seconds;
        if (car.waited > GIVES_UP_AFTER_S) car.turn = null;
      }
      const toCrossing = alone || !car.wanted ? Infinity : Math.min(car.curve ? Infinity : crossingAhead(car, track), turningAhead(car, track));
      if (toCrossing === Infinity) car.held = 0;
      else if (car.held < WAITS_AT_MOST_S && car.v ** 2 < 2 * TOO_LATE * Math.max(0.4, toCrossing)) {
        change = Math.min(change, pull(car, allowed * own, toCrossing + 1.2, 0));
        if (car.v < 1) car.held += seconds;
      }
      while (car.light < road.lights.length && road.lights[car.light].at < front - 0.5) car.light += 1;
      const light = road.lights[car.light];
      if (light && light.at - front < 120 && isRed(light, time)) {
        const toLight = light.at - front;
        if (car.v ** 2 < 2 * TOO_LATE * Math.max(0.4, toLight)) change = Math.min(change, pull(car, allowed * own, toLight + 1.2, 0));
      }
      if (sort[look] === BUS && car.stop < road.stops.length) {
        const toStop = road.stops[car.stop] - front;
        const calls = (i * 7 + car.stop * 3) % 5 < 3;
        if (!calls || toStop < -2) {
          car.stop += 1;
          car.wait = -1;
        } else if (toStop < 80) {
          change = Math.min(change, pull(car, allowed * own, toStop + 2, 0));
          if (car.v < 0.4 && toStop < 3 && car.wait < 0) car.wait = 9 + 10 * tint[look];
          if (car.wait >= 0) {
            car.wait -= seconds;
            if (car.wait < 0) car.stop += 1;
          }
        }
      }
      car.minds = false;
      for (const at of people) {
        const free = at - front - KEEPS_OFF_M;
        if (car.curve || free < -KEEPS_OFF_M || free > 60 || car.v ** 2 >= 2 * TOO_LATE * Math.max(0.4, free)) continue;
        const slows = pull(car, allowed * own, free + GAP_M, 0);
        if (slows < change) [change, car.minds] = [slows, true];
      }
      const before = car.v;
      car.v = Math.max(0, car.v + change * seconds);
      const moved = ((before + car.v) / 2) * seconds;
      if (car.curve) {
        car.rest -= moved;
        if (car.rest <= 0) {
          car.s -= car.rest;
          [car.curve, car.rest] = [null, 0];
        }
      } else car.s += moved;
      while (car.k < track.count - 2 && road.along[car.k + 1] <= car.s) car.k += 1;
      const braking = change < -0.7 || car.v < 0.2 ? 1 : 0;
      car.brake += (braking - car.brake) * Math.min(1, seconds * 8);
      if (car.v > 1 && !beside) car.lane += clamp(lane - car.lane, -seconds / CHANGES_LANE_S, seconds / CHANGES_LANE_S);
      const next = ways?.[car.asked + 1]?.from.s ?? Infinity;
      const wanted = Boolean(car.curve || car.turn) || car.s < car.keep || (track.samples[car.k * SAMPLE + FIRST] * a) / track.full > rank[i]
        || (car.wanted && car.seen === 1 && next - car.s > 0 && next - car.s < ON_TO_NEXT_M);
      const isFree = () => gap > 1 && cars.every((other) => other === car || !other.wanted || Math.abs(other.lane - car.lane) >= 0.75 || Math.abs(other.s - car.s) > (other.length + length) / 2 + 1);
      if (!wanted || car.wanted || isFree()) car.wanted = wanted;
      car.seen = clamp(car.seen + (car.wanted ? seconds : -seconds) / APPEARS_S, 0, 1);
      const room = ahead && car.wanted ? Math.max(1, (gap + length) / (length + 0.8)) : 9;
      car.next = room;
      if (ahead && car.wanted) ahead.next = Math.min(ahead.next, room);
      if (car.turn && car.s >= car.turn.way.begins && setOff(car, state)) left.add(car);
    }
    for (const car of cars) car.room += (car.next - car.room) * Math.min(1, seconds * 3);
    state.cars = cars.filter((car) => car.s < end - 0.01 && !left.has(car));
    for (let at = 1; at < state.cars.length; at += 1) {
      const car = state.cars[at];
      let to = at;
      for (; to > 0 && state.cars[to - 1].s < car.s; to -= 1) state.cars[to] = state.cars[to - 1];
      state.cars[to] = car;
    }
  }

  function open(track, [from, to], time, rates) {
    const state = { from, to, cars: [], waiting: [], taken: new Set(), gone: [], over: 0 };
    fill(track, state, from, to, time - WARM_UP_S);
    for (let left = WARM_UP_S - WARM_UP_STEP_S; left >= 0; left -= WARM_UP_STEP_S) advance(track, state, time - left, WARM_UP_STEP_S, rates, true);
    return state;
  }

  /** Finds where cars may turn, for the streets around the view, and again when the view has moved on. */
  function findExits(near) {
    const wide = (by) => near.map((edge, i) => edge + (i < 2 ? -by : by));
    const [west, south, east, north] = wide(REACH_M);
    if (known && west >= known[0] && south >= known[1] && east <= known[2] && north <= known[3]) return;
    known = wide(REACH_M + KNOWN_BEYOND_M);
    exits = exitsOf(junctionsOf(tracks, shapeOf, known), shapeOf);
    for (const { cars } of driven.values()) for (const car of cars) car.asked = -1;
  }

  return {
    fleet,
    shapeOf,
    on: (track) => driven.get(track)?.cars ?? [],
    /** Somebody walks over `track` at `s` metres along it. Holds until the cars have driven on once. */
    mind(track, s) {
      if (!inTheRoad.has(track)) inTheRoad.set(track, []);
      inTheRoad.get(track).push(s);
    },
    /** Takes up the roads around `near` and leaves the others. With `all` at once, else a few in each picture. */
    look(near, time, rates, all = false) {
      let spare = all ? Infinity : NEW_ROADS_A_FRAME;
      if (box?.every((value, i) => value === near[i])) return;
      findExits(near);
      let done = true;
      for (const track of tracks) {
        const part = stretch(track, near);
        const state = driven.get(track);
        if (!part) driven.delete(track);
        else if (state) {
          if (part[0] < state.from) fill(track, state, part[0], state.from, time);
          if (part[1] > state.to) fill(track, state, state.to, part[1], time);
          [state.from, state.to] = part;
          const [start, end] = part.map(shapeOf(track).metres);
          state.cars = state.cars.filter(({ s }) => s >= start - 1 && s <= end);
        } else if (spare > 0) {
          spare -= 1;
          driven.set(track, open(track, part, time, rates));
        } else done = false;
      }
      box = done ? [...near] : null;
    },
    /** Drives on by `seconds`, to `time`. */
    run(time, seconds, rates) {
      const steps = Math.ceil(seconds / LONGEST_S);
      for (let left = steps - 1; left >= 0; left -= 1) {
        turning = [...driven].flatMap(([track, { cars }]) => cars.filter((car) => car.curve).map((car) => ({ car, pose: poseOf(car, track) })));
        for (const [track, state] of driven) advance(track, state, time - (left * seconds) / steps, seconds / steps, rates);
      }
      inTheRoad = new Map();
    },
    forget() {
      driven.clear();
      away.clear();
      box = null;
    },
    cars: () => [...driven].flatMap(([track, { cars }]) => cars.map((car) => ({ ...car, track }))),
    draw({ matrix, centre: [middleX, middleY], hills, pixels, close, boost }, model) {
      for (const [track, { cars }] of driven) {
        const { samples, count } = track;
        const { along } = shapeOf(track);
        const length = along[count - 1];
        for (const car of cars) {
          const shown = Math.min(car.seen, car.arrived ? 1 : car.s / END_M, car.turn ? 1 : (length - car.s) / END_M);
          if (shown <= 0.02) continue;
          const { look, k } = car;
          const { x: worldX, y: worldY, z: height, east, north } = poseOf(car, track);
          const [x, y, z] = [worldX - middleX, worldY - middleY, hills ? height : 0];
          const size = onScreen(matrix, x, y, z) * pixels;
          const shaped = smooth(close[0], close[1], size);
          if (shaped <= 0) continue;
          const larger = clamp(boost.pixels / size, 1, Math.min(boost.most, Math.max(1, car.room)));
          const slope = hills ? (samples[(k + 1) * SAMPLE + Z] - samples[k * SAMPLE + Z]) / (along[k + 1] - along[k] || 1) : 0;
          model(sort[look], x, y, z, larger * Math.min(smooth(0, 0.25, shown), shaped), east, north, slope, tint[look], car.brake);
        }
      }
    },
  };
}
