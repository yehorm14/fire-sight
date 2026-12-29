/**
 * Turns the files of traffic_flow.py and people_flow.py into timetables: for each line of streets, where something
 * that travels it is after every STEP seconds. One place in a timetable then holds as many cars as a real road
 * would: slow streets fill up and fast ones thin out, without another rule.
 */

const EARTH_M = 40_075_016.68557849;
const KMH = 1 / 3.6;
const STEP = { cars: 1, people: 8 };
/** How a sample is laid out. SIDE is metres to the left of the line, and `ratesOf` says what FIRST, SECOND and THIRD are. */
export const X = 0;
export const Y = 1;
export const Z = 2;
export const SIDE = 3;
export const FIRST = 4;
export const SECOND = 5;
export const THIRD = 6;
export const SAMPLE = 7;

/** Numbers between 0 and 1, the same ones each time. */
export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** The place the files measure from, in Web Mercator with the world 1 across, and one metre there. */
export function frameOf([lon, lat]) {
  const angle = (lat * Math.PI) / 180;
  return {
    x: (lon + 180) / 360,
    y: 0.5 - Math.log(Math.tan(Math.PI / 4 + angle / 2)) / (2 * Math.PI),
    metre: 1 / (EARTH_M * Math.cos(angle)),
  };
}

const list = (value, check, name) => {
  if (!Array.isArray(value) || !value.every(check)) throw new Error(`The moving streets are not as expected: ${name}.`);
  return value;
};

/** Every line as { points: [[x, y, z]], runs: [[count, ...facts]] }, in metres. */
export function unpack({ step, run, lines }) {
  return list(lines, (line) => Array.isArray(line?.p) && Array.isArray(line.r) && line.p.length % 3 === 0 && line.r.length % run.length === 0, 'lines')
    .map(({ p, r, m }) => {
      const points = [];
      let [x, y, z] = [0, 0, 0];
      for (let i = 0; i < p.length; i += 3) {
        [x, y, z] = [x + p[i], y + p[i + 1], z + p[i + 2]];
        points.push([x * step, y * step, z * step]);
      }
      const runs = [];
      for (let i = 0; i < r.length; i += run.length) runs.push(r.slice(i, i + run.length));
      return { points, runs, motorway: m === 1 };
    });
}

/** Samples a line every `step` seconds. `factsOf(run)` gives { speed, side, first, second, third } in metres and seconds. */
export function timetable({ points, runs }, step, factsOf) {
  const out = [];
  let [at, until] = [0, runs[0][0]];
  let facts = factsOf(runs[0]);
  let untilNext = 0;
  const push = (a, b, share) => out.push(
    a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share, facts.side, facts.first, facts.second, facts.third,
  );
  for (let i = 1; i < points.length; i += 1) {
    while (i >= until && at + 1 < runs.length) {
      at += 1;
      until += runs[at][0];
      facts = factsOf(runs[at]);
    }
    const [a, b] = [points[i - 1], points[i]];
    const takes = Math.hypot(b[0] - a[0], b[1] - a[1]) / facts.speed;
    let t = untilNext;
    for (; t < takes; t += step) push(a, b, t / takes);
    untilNext = t - takes;
  }
  return Float32Array.from(out);
}

function boxOf(samples) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < samples.length; i += SAMPLE) {
    box[0] = Math.min(box[0], samples[i]);
    box[1] = Math.min(box[1], samples[i + 1]);
    box[2] = Math.max(box[2], samples[i]);
    box[3] = Math.max(box[3], samples[i + 1]);
  }
  return box;
}

const DAYS = ['weekday', 'weekend'];
const hoursOf = (value, name) => Object.fromEntries(DAYS.map((day) => {
  const hours = list(value?.[day], Number.isFinite, name);
  if (hours.length !== 24) throw new Error(`The moving streets are not as expected: ${name}.`);
  return [day, hours];
}));

/**
 * How many pass a place in a second is first * rates[0] + second * rates[1] + third * rates[2], at an hour.
 * Cars: `first` is vehicles a day. People: `first` is people by night, `second` people by day and `third` shops
 * and places to eat, each for every metre walked in a second.
 */
export function ratesOf(kind, data) {
  if (kind === 'cars') {
    const [street, motorway] = ['street', 'motorway'].map((road) => hoursOf(data.hours?.[road], road));
    return (day, hour, onMotorway) => [(onMotorway ? motorway : street)[day][hour] / 3600, 0, 0];
  }
  const [walking, out, shoppers] = ['walking', 'out', 'shoppers'].map((name) => hoursOf(data[name], name));
  return (day, hour) => [walking[day][hour] * (1 - out[day][hour]), walking[day][hour] * out[day][hour], shoppers[day][hour]];
}

const SORTS = ['car', 'saloon', 'suv', 'van', 'lorry', 'bus'];
function sortOf(mix, draw, pick) {
  let left = draw;
  for (const name of ['van', 'lorry', 'bus']) {
    if (left < mix[name]) return SORTS.indexOf(name);
    left -= mix[name];
  }
  return Math.floor(pick * 3);
}

/**
 * Everything that can move: `tracks` with their timetables, and one entry per mover in flat arrays. There are as
 * many as the busiest hour needs. Each shows where the rate is above its `rank` times the track's `full`.
 */
export function createFleet(kind, data) {
  const rates = ratesOf(kind, data);
  const cars = kind === 'cars';
  const step = STEP[kind];
  const walk = cars ? 0 : data.km_h * KMH;
  const factsOf = cars
    ? ([, flow, speed, side]) => ({ speed: speed * KMH, side: side / 100, first: flow, second: 0, third: 0 })
    : ([, night, day, shops, path]) => ({ speed: walk, side: path ? 0 : 1, first: (night / 1000) * walk, second: (day / 1000) * walk, third: (shops / 1000) * walk });
  const tracks = [];
  const movers = { phase: [], rank: [], side: [], sort: [], tint: [] };
  const random = randomFrom(cars ? 1 : 2);
  for (const line of unpack(data)) {
    const samples = timetable(line, step, factsOf);
    const count = samples.length / SAMPLE;
    if (count < 4) continue;
    let most = 0;
    const facts = line.runs.map(factsOf);
    const [first, second, third] = ['first', 'second', 'third'].map((name) => Math.max(...facts.map((run) => run[name])));
    for (const day of DAYS) {
      for (let hour = 0; hour < 24; hour += 1) {
        const [a, b, c] = rates(day, hour, line.motorway);
        for (const run of facts) most = Math.max(most, run.first * a + run.second * b + run.third * c);
      }
    }
    const seconds = (count - 1) * step;
    const needed = Math.ceil(most * seconds);
    if (!needed) continue;
    const lanes = cars ? Math.max(...line.runs.map((run) => run[4])) : 1;
    const start = random();
    tracks.push({ samples, count, step, seconds, motorway: line.motorway, full: needed / seconds, box: boxOf(samples), first, second, third, from: movers.phase.length, movers: needed });
    for (let i = 0; i < needed; i += 1) {
      /** Evenly along the line but for a little, so that no car drives inside the one ahead. */
      movers.phase.push(((i + 0.5 + (random() - 0.5) * (cars ? 0.6 : 1)) / needed) * seconds);
      movers.rank.push((start + i * 0.6180339887) % 1);
      /** Cars: the lane. People: which way they walk, and which side of the street they keep to. */
      movers.side.push(cars ? i % lanes : (random() < 0.5 ? -1 : 1) * (4.5 + random() * 2.5));
      movers.sort.push(cars ? sortOf(data.mix[line.motorway ? 'motorway' : 'street'], random(), random()) : Number(random() < 0.5));
      movers.tint.push(random());
    }
  }
  return {
    kind,
    frame: frameOf(data.origin),
    rates,
    tracks,
    size: movers.phase.length,
    ...Object.fromEntries(['phase', 'rank', 'side', 'tint'].map((name) => [name, Float32Array.from(movers[name])])),
    sort: Uint8Array.from(movers.sort),
  };
}
