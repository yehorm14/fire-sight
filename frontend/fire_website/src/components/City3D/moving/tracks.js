/**
 * Turns the files of traffic_flow.py and people_flow.py into timetables: for each line of streets, where something
 * that travels it is after every STEP seconds. One place in a timetable then holds as many cars as a real road
 * would: slow streets fill up and fast ones thin out, without another rule.
 */

const EARTH_M = 40_075_016.68557849;
const KMH = 1 / 3.6;
const STEP = { cars: 1, people: 8 };
/**
 * How a sample is laid out. `ratesOf` says what FIRST, SECOND and THIRD are.
 * SIDE is how many metres to the left of the line cars drive, or how far from it the kerb is for walkers, 0 on a path.
 * PAVEMENT is 1 where a street has one only to the left of the line, -1 only to the right, and 0 with both.
 */
export const X = 0;
export const Y = 1;
export const Z = 2;
export const SIDE = 3;
export const FIRST = 4;
export const SECOND = 5;
export const THIRD = 6;
export const PAVEMENT = 7;
export const SAMPLE = 8;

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

/**
 * Every line as { points: [[x, y, z]], runs: [[count, ...facts]], road, lights: [[along, from, green]], stops: [along] },
 * in metres. A file with two `axes` is of flat ground. `road` names the hours that the line follows.
 */
export function unpack({ step, run, lines, axes = 3 }) {
  return list(lines, (line) => Array.isArray(line?.p) && Array.isArray(line.r) && line.p.length % axes === 0 && line.r.length % run.length === 0, 'lines')
    .map(({ p, r, m, h, s = [], b = [] }) => {
      const points = [];
      let [x, y, z] = [0, 0, 0];
      for (let i = 0; i < p.length; i += axes) {
        [x, y, z] = [x + p[i], y + p[i + 1], axes === 3 ? z + p[i + 2] : 0];
        points.push([x * step, y * step, z * step]);
      }
      const runs = [];
      for (let i = 0; i < r.length; i += run.length) runs.push(r.slice(i, i + run.length));
      const lights = [];
      for (let i = 0; i < s.length; i += 3) lights.push(s.slice(i, i + 3));
      return { points, runs, road: h ?? (m === 1 ? 'motorway' : 'street'), motorway: m === 1, lights, stops: b };
    });
}

/** Samples a line every `step` seconds. `factsOf(run)` gives { speed, side, first, second, third } in metres and seconds. */
export function timetable({ points, runs }, step, factsOf) {
  const out = [];
  let [at, until] = [0, runs[0][0]];
  let facts = factsOf(runs[0]);
  let untilNext = 0;
  const push = (a, b, share) => out.push(
    a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share, facts.side, facts.first, facts.second, facts.third, facts.pavement ?? 0,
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

/** When the timetable of a line passes each of `places`, in rising metres along it, and when each of its runs ends. */
export function clockOf({ points, runs }, places, factsOf) {
  const [passed, ends] = [[], []];
  let [at, until, metres, seconds, next] = [0, runs[0][0], 0, 0, 0];
  for (let i = 1; i < points.length; i += 1) {
    while (i >= until && at + 1 < runs.length) {
      ends.push(seconds);
      at += 1;
      until += runs[at][0];
    }
    const length = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const { speed } = factsOf(runs[at]);
    for (; next < places.length && places[next] <= metres + length; next += 1) passed.push(seconds + (places[next] - metres) / speed);
    metres += length;
    seconds += length / speed;
  }
  while (passed.length < places.length) passed.push(seconds);
  while (ends.length < runs.length) ends.push(seconds);
  return { passed, ends };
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

/** The box [west, south, east, north] in degrees that holds all of `tracks`. */
function degreesOf(tracks, { x, y, metre }) {
  const edge = (i, pick) => pick(...tracks.map(({ box }) => box[i])) * metre;
  const lon = (east) => (x + east) * 360 - 180;
  const lat = (north) => (Math.atan(Math.sinh((0.5 - y + north) * 2 * Math.PI)) * 180) / Math.PI;
  return [lon(edge(0, Math.min)), lat(edge(1, Math.min)), lon(edge(2, Math.max)), lat(edge(3, Math.max))];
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
 * and places to eat, each for every metre walked in a second. `road` is the one of a line of `unpack`.
 */
export function ratesOf(kind, data) {
  if (kind === 'cars') {
    const hours = Object.fromEntries(Object.entries(data.hours ?? {}).map(([road, value]) => [road, hoursOf(value, road)]));
    return (day, hour, road) => [hours[road][day][hour] / 3600, 0, 0];
  }
  const [walking, out, shoppers] = ['walking', 'out', 'shoppers'].map((name) => hoursOf(data[name], name));
  return (day, hour) => [walking[day][hour] * (1 - out[day][hour]), walking[day][hour] * out[day][hour], shoppers[day][hour]];
}

const withMost = (at) => ({ at, most: Math.max(...DAYS.flatMap((day) => Array.from({ length: 24 }, (_, hour) => at(day, hour)))) });

/**
 * How many are on the move, from `sums`: for each road, what FIRST, SECOND and THIRD come to over all of its lines.
 * `now(ratesHere)` takes a function from a road to its rates, `at(day, hour)` an hour, and `most` is the busiest hour.
 */
function crowdOf(sums, rates) {
  const now = (ratesHere) => Object.entries(sums).reduce(
    (total, [road, each]) => total + ratesHere(road).reduce((sum, rate, i) => sum + rate * each[i], 0), 0,
  );
  return { now, ...withMost((day, hour) => now((road) => rates(day, hour, road))) };
}

/** The same of several fleets together. */
export const crowdOfAll = (fleets) => withMost((day, hour) => fleets.reduce((sum, { crowd }) => sum + crowd.at(day, hour), 0));

const SORTS = ['car', 'saloon', 'suv', 'van', 'lorry', 'bus'];
function sortOf(mix, draw, pick) {
  let left = draw;
  for (const name of ['van', 'lorry', 'bus']) {
    if (left < mix[name]) return SORTS.indexOf(name);
    left -= mix[name];
  }
  return Math.floor(pick * 3);
}

/** What cars need besides the timetable to be driven along it by drive.js. */
function rulesOf(line, factsOf) {
  const { ends, passed } = clockOf(line, line.lights.map(([along]) => along), factsOf);
  return {
    runs: line.runs.map((run, i) => ({ until: ends[i], lanes: run[4], speed: factsOf(run).speed })),
    lights: line.lights.map(([, from, green], i) => ({ at: passed[i], from, green })),
    stops: clockOf(line, line.stops, factsOf).passed,
  };
}

/** Walkers: how many of them set off beside somebody, and how much faster or slower than usual they go. Assumed. */
const [PAIRS, PAIR_PACE, BESIDE_M] = [0.28, 0.92, 0.65];
const paceOf = (a, b) => Math.min(1.4, Math.max(0.65, 1.04 + (a + b - 1) * 0.4));

/**
 * Everything that can move: `tracks` with their timetables, and one entry per mover in flat arrays. There are as
 * many as the busiest hour needs. Each shows where the rate is above its `rank` times the track's `full`.
 */
export function createFleet(kind, data) {
  const rates = ratesOf(kind, data);
  if (kind === 'cars' && !data.lines?.every(({ h, m }) => data.hours?.[h ?? (m === 1 ? 'motorway' : 'street')])) throw new Error('The moving streets are not as expected: hours.');
  const cars = kind === 'cars';
  const step = STEP[kind];
  const walk = cars ? 0 : data.km_h * KMH;
  const factsOf = cars
    ? ([, flow, speed, side]) => ({ speed: speed * KMH, side: side / 100, first: flow, second: 0, third: 0 })
    : ([, night, day, shops, sort]) => ({ speed: walk, side: data.pavements[sort][0] / 10, pavement: data.pavements[sort][1], first: (night / 1000) * walk, second: (day / 1000) * walk, third: (shops / 1000) * walk });
  const tracks = [];
  const movers = { phase: [], rank: [], side: [], sort: [], tint: [], pace: [] };
  const random = randomFrom(cars ? 1 : 2);
  const sums = {};
  for (const line of unpack(data)) {
    const samples = timetable(line, step, factsOf);
    const count = samples.length / SAMPLE;
    if (count < 4) continue;
    let most = 0;
    const facts = line.runs.map(factsOf);
    const [first, second, third] = ['first', 'second', 'third'].map((name) => Math.max(...facts.map((run) => run[name])));
    for (const day of DAYS) {
      for (let hour = 0; hour < 24; hour += 1) {
        const [a, b, c] = rates(day, hour, line.road);
        for (const run of facts) most = Math.max(most, run.first * a + run.second * b + run.third * c);
      }
    }
    const seconds = (count - 1) * step;
    const needed = Math.ceil(most * seconds);
    if (!needed) continue;
    sums[line.road] ??= [0, 0, 0];
    for (let i = 0; i < samples.length; i += SAMPLE) {
      for (let k = 0; k < 3; k += 1) sums[line.road][k] += samples[i + FIRST + k] * step;
    }
    const lanes = cars ? Math.max(...line.runs.map((run) => run[4])) : 1;
    const start = random();
    tracks.push({ samples, last: line.points.at(-1), count, step, seconds, road: line.road, motorway: line.motorway, full: needed / seconds, box: boxOf(samples), first, second, third, from: movers.phase.length, movers: needed, ...(cars && rulesOf(line, factsOf)) });
    let beside = false;
    for (let i = 0; i < needed; i += 1) {
      if (beside) {
        const other = movers.phase.length - 1;
        const side = movers.side[other];
        movers.phase.push(movers.phase[other]);
        movers.rank.push(movers.rank[other]);
        movers.pace.push(movers.pace[other]);
        movers.side.push(side + Math.sign(side) * BESIDE_M);
        movers.sort.push(Number(random() < 0.5));
        movers.tint.push(random());
        beside = false;
        continue;
      }
      beside = !cars && i + 1 < needed && random() < PAIRS;
      /** Evenly along the line but for a little, so that no car drives inside the one ahead. */
      movers.phase.push(((i + 0.5 + (random() - 0.5) * (cars ? 0.6 : 1)) / needed) * seconds);
      movers.rank.push((start + i * 0.6180339887) % 1);
      /** Cars: the lane. People: which way they walk, and how far from the middle of a narrow street. */
      movers.side.push(cars ? i % lanes : (random() < 0.5 ? -1 : 1) * (4.5 + random() * (beside ? 1.85 : 2.5)));
      movers.pace.push(cars ? 1 : beside ? PAIR_PACE : paceOf(random(), random()));
      movers.sort.push(cars ? sortOf(data.mix[line.motorway ? 'motorway' : 'street'], random(), random()) : Number(random() < 0.5));
      movers.tint.push(random());
    }
  }
  const frame = frameOf(data.origin);
  return {
    kind,
    closer: !cars && data.axes === 2,
    frame,
    within: degreesOf(tracks, frame),
    roads: Object.keys(sums),
    rates,
    crowd: crowdOf(sums, rates),
    cycle: data.cycle_s ?? 1,
    tracks,
    size: movers.phase.length,
    ...Object.fromEntries(['phase', 'rank', 'side', 'tint', 'pace'].map((name) => [name, Float32Array.from(movers[name])])),
    sort: Uint8Array.from(movers.sort),
  };
}
