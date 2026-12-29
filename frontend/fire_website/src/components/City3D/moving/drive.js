/**
 * Drives the cars that are close enough to have a shape: they speed up, keep their distance, slow down for bends,
 * and queue at red lights, and buses wait at their stops. The timetable in tracks.js says which car comes to a road
 * and when, so as many pass as it says; from there on each one follows the car ahead (the Intelligent Driver Model of
 * Treiber, Hennecke and Helbing, 2000). Only the stretch of each road around the view is driven.
 */
import { LANE_M, onScreen, smooth } from './place';
import { FIRST, SAMPLE, SIDE, X, Y, Z } from './tracks';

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
const WARM_UP_S = 100;
const [LONGEST_S, WARM_UP_STEP_S] = [0.25, 0.5];
const NEW_ROADS_A_FRAME = 3;
const [APPEARS_S, CHANGES_LANE_S, END_M] = [0.8, 2.5, 10];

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
    const car = { i, s, k, v: road.limit[k], lane, length: LENGTH[sort[i]], light: 0, stop: 0, wait: -1, seen: 0, brake: 0, room: 1, wanted: true };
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
    const best = PULLS[sort[car.i]];
    const free = car.v <= allowed ? best * (1 - (car.v / allowed) ** 4) : -Math.min(BRAKES * 1.2, (car.v - allowed) * 1.5);
    if (gap === Infinity) return free;
    const wish = GAP_M + Math.max(0, car.v * GAP_S + (car.v * (car.v - v)) / (2 * Math.sqrt(best * BRAKES)));
    return Math.max(-BRAKES_HARDEST, Math.min(free, best) - best * (wish / Math.max(0.3, gap)) ** 2);
  };

  function advance(track, state, time, seconds, rates) {
    const road = shapeOf(track);
    const { cars, waiting } = state;
    const [a] = rates(track.motorway);
    const start = road.metres(state.from);
    const end = road.metres(state.to);
    for (let i = track.from; i < track.from + track.movers; i += 1) {
      if (wrap(phase[i] + time - state.from, track.seconds) < seconds) waiting.push(i);
    }
    while (waiting.length) {
      const car = carAt(track, waiting[0], state.from);
      const last = cars.findLast((other) => other.wanted && Math.abs(other.lane - car.lane) < 0.75);
      const gap = last ? last.s - start - (last.length + car.length) / 2 : Infinity;
      if (gap < GAP_M) break;
      car.v = Math.min(car.v, last && gap < 40 ? last.v + gap / 4 : car.v);
      cars.push(car);
      waiting.shift();
    }
    for (let at = 0; at < cars.length; at += 1) {
      const car = cars[at];
      const { i, length } = car;
      const front = car.s + length / 2;
      let ahead = null;
      for (let j = at - 1; j >= 0 && !ahead; j -= 1) if (cars[j].wanted && Math.abs(cars[j].lane - car.lane) < 0.75) ahead = cars[j];
      const gap = ahead ? ahead.s - car.s - (ahead.length + length) / 2 : Infinity;
      const own = 0.92 + 0.16 * tint[i];
      const allowed = road.limit[car.k] + (road.limit[car.k + 1] - road.limit[car.k]) * clamp((car.s - road.along[car.k]) / (road.along[car.k + 1] - road.along[car.k] || 1), 0, 1);
      let change = pull(car, allowed * own, gap, ahead?.v ?? 0);
      while (car.light < road.lights.length && road.lights[car.light].at < front - 0.5) car.light += 1;
      const light = road.lights[car.light];
      if (light && light.at - front < 120 && isRed(light, time)) {
        const left = light.at - front;
        if (car.v ** 2 < 2 * TOO_LATE * Math.max(0.4, left)) change = Math.min(change, pull(car, allowed * own, left + 1.2, 0));
      }
      if (sort[i] === BUS && car.stop < road.stops.length) {
        const left = road.stops[car.stop] - front;
        const calls = (i * 7 + car.stop * 3) % 5 < 3;
        if (!calls || left < -2) {
          car.stop += 1;
          car.wait = -1;
        } else if (left < 80) {
          change = Math.min(change, pull(car, allowed * own, left + 2, 0));
          if (car.v < 0.4 && left < 3 && car.wait < 0) car.wait = 9 + 10 * tint[i];
          if (car.wait >= 0) {
            car.wait -= seconds;
            if (car.wait < 0) car.stop += 1;
          }
        }
      }
      const before = car.v;
      car.v = Math.max(0, car.v + change * seconds);
      car.s += ((before + car.v) / 2) * seconds;
      while (car.k < track.count - 2 && road.along[car.k + 1] <= car.s) car.k += 1;
      const braking = change < -0.7 || car.v < 0.2 ? 1 : 0;
      car.brake += (braking - car.brake) * Math.min(1, seconds * 8);
      const lane = Math.min(side[i], road.lanes[car.k] - 1);
      if (car.v > 1) car.lane += clamp(lane - car.lane, -seconds / CHANGES_LANE_S, seconds / CHANGES_LANE_S);
      const wanted = (track.samples[car.k * SAMPLE + FIRST] * a) / track.full > rank[i];
      const isFree = () => gap > 1 && cars.every((other) => other === car || !other.wanted || Math.abs(other.lane - car.lane) >= 0.75 || Math.abs(other.s - car.s) > (other.length + length) / 2 + 1);
      if (!wanted || car.wanted || isFree()) car.wanted = wanted;
      car.seen = clamp(car.seen + (car.wanted ? seconds : -seconds) / APPEARS_S, 0, 1);
      const room = ahead && car.wanted ? Math.max(1, (gap + length) / (length + 0.8)) : 9;
      car.next = room;
      if (ahead && car.wanted) ahead.next = Math.min(ahead.next, room);
    }
    for (const car of cars) car.room += (car.next - car.room) * Math.min(1, seconds * 3);
    state.cars = cars.filter((car) => car.s < end - 0.01);
    for (let at = 1; at < state.cars.length; at += 1) {
      const car = state.cars[at];
      let to = at;
      for (; to > 0 && state.cars[to - 1].s < car.s; to -= 1) state.cars[to] = state.cars[to - 1];
      state.cars[to] = car;
    }
  }

  function open(track, [from, to], time, rates) {
    const state = { from, to, cars: [], waiting: [] };
    fill(track, state, from, to, time - WARM_UP_S);
    for (let left = WARM_UP_S - WARM_UP_STEP_S; left >= 0; left -= WARM_UP_STEP_S) advance(track, state, time - left, WARM_UP_STEP_S, rates);
    return state;
  }

  return {
    /** Takes up the roads around `near` and leaves the others. With `all` at once, else a few in each picture. */
    look(near, time, rates, all = false) {
      let spare = all ? Infinity : NEW_ROADS_A_FRAME;
      if (box?.every((value, i) => value === near[i])) return;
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
      for (const [track, state] of driven) {
        for (let left = steps - 1; left >= 0; left -= 1) advance(track, state, time - (left * seconds) / steps, seconds / steps, rates);
      }
    },
    forget() {
      driven.clear();
      box = null;
    },
    cars: () => [...driven].flatMap(([track, { cars }]) => cars.map((car) => ({ ...car, track }))),
    draw({ matrix, centre: [middleX, middleY], hills, pixels, close, boost }, model) {
      for (const [track, { cars }] of driven) {
        const { samples, count } = track;
        const { along } = shapeOf(track);
        const length = along[count - 1];
        for (const car of cars) {
          const shown = Math.min(car.seen, car.s / END_M, (length - car.s) / END_M);
          if (shown <= 0.02) continue;
          const { i, k } = car;
          const t = clamp((car.s - along[k]) / (along[k + 1] - along[k] || 1), 0, 1);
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
          const off = level(SIDE) + car.lane * LANE_M;
          const x = curve(X, w0, w1, w2, w3) - north * off - middleX;
          const y = curve(Y, w0, w1, w2, w3) + east * off - middleY;
          const z = hills ? level(Z) : 0;
          const size = onScreen(matrix, x, y, z) * pixels;
          const shaped = smooth(close[0], close[1], size);
          if (shaped <= 0) continue;
          const larger = clamp(boost.pixels / size, 1, Math.min(boost.most, Math.max(1, car.room)));
          const slope = hills ? (samples[at + SAMPLE + Z] - samples[at + Z]) / (along[k + 1] - along[k] || 1) : 0;
          model(sort[i], x, y, z, larger * Math.min(smooth(0, 0.25, shown), shaped), east, north, slope, tint[i], car.brake);
        }
      }
    },
  };
}
