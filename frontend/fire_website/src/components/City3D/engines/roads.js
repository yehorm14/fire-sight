import { flatAround, holds, metresBetween } from '../shape';

/** The road files of docs/ARRIVALS.md, and the quickest way to a fire on them. Nothing here fetches or knows the map. */
const DEGREES = 1e5;
/** Stations this near are asked about: more would only be further away, and their roads take longer to load. */
const STATIONS = 6;
const LEAST_ENGINES = 5;
/** Roads are loaded this far around the fire and those stations, for ways that go around something. */
const AROUND_M = 1500;
/** A fire further than this from every street is not somewhere an engine can drive to. */
const STREET_M = 300;
const MOTORWAY = 0;
/** Up to this kind (tertiary) a crossing road makes an engine slow down. */
const CROSSING = 4;

const keyOf = (x, y) => (x + 18e6) * 1e8 + y + 9e6;

/** The region that a [lon, lat] is in, or null. */
export const regionAt = ({ regions }, place) => regions
  .find(({ outline }) => outline.some((ring) => holds({ type: 'Polygon', coordinates: [ring] }, place))) ?? null;

/** Whether an hour is one at which the crews of a region that only work by day are away. */
export const atNight = ({ day }, hour) => Boolean(day) && (hour < day[0] || hour >= day[1]);

/** What a crew of index.json is at night. A crew that is away then has no entry. */
const NIGHT_CREWS = { 'full-time': 'full-time', 'on-call': 'on-call', 'day-on-call': 'on-call' };

/** The region with the stations as they are at an hour, their crews full-time or on call. */
export function onDuty(region, hour) {
  const night = atNight(region, hour);
  const crewOf = (crew) => (night ? NIGHT_CREWS[crew] : crew === 'on-call' ? crew : 'full-time');
  return { ...region, stations: region.stations.map((station) => ({ ...station, crew: crewOf(station.crew) })).filter(({ crew }) => crew) };
}

/** The stations nearest to a place, with at least LEAST_ENGINES engines between them. */
export function stationsNear({ stations }, place) {
  const sorted = [...stations].sort((a, b) => metresBetween(a.at, place) - metresBetween(b.at, place));
  let count = 0;
  return sorted.filter(({ engines }, i) => {
    const wanted = i < STATIONS || count < LEAST_ENGINES;
    if (wanted) count += engines;
    return wanted;
  });
}

/** The names of a region's files around all of `places`. */
export function tilesAround({ tiles }, [width, height], places) {
  const { from } = flatAround(places[0]);
  const [lon, lat] = from([AROUND_M, AROUND_M]);
  const [across, up] = [lon - places[0][0], lat - places[0][1]];
  const edge = (axis, pick, margin, size) => Math.floor((pick(...places.map((place) => place[axis])) + margin) / size);
  const [west, east] = [edge(0, Math.min, -across, width), edge(0, Math.max, across, width)];
  const [south, north] = [edge(1, Math.min, -up, height), edge(1, Math.max, up, height)];
  return tiles.filter((name) => {
    const [x, y] = name.split('_').map(Number);
    return x >= west && x <= east && y >= south && y <= north;
  });
}

/** One file as [{ kind, name, both, line, metres, from, to }], from and to being the junctions at its ends. */
export function readTile(file, tileName, [width, height]) {
  const { names, kind, name, sizes, points } = file;
  const [east, north] = tileName.split('_').map(Number);
  let [x, y] = [Math.round(east * width * DEGREES), Math.round(north * height * DEGREES)];
  let point = 0;
  return sizes.map((size, i) => {
    const line = [];
    let [from, metres] = [0, 0];
    for (let step = 0; step < size; step += 1) {
      x += points[point];
      y += points[point + 1];
      point += 2;
      line.push([x / DEGREES, y / DEGREES]);
      if (step) metres += metresBetween(line[step - 1], line[step]);
      else from = keyOf(x, y);
    }
    return { kind: kind[i] >> 1, both: kind[i] % 2 === 0, name: name[i] ? names[name[i] - 1] : null, line, metres, from, to: keyOf(x, y) };
  });
}

/** The point of a line in metres that is nearest to (0, 0): how far off it is, and how far along the line. */
function nearestOn(flat) {
  let [best, along, gone] = [Infinity, 0, 0];
  for (let i = 1; i < flat.length; i += 1) {
    const [[ax, ay], [bx, by]] = [flat[i - 1], flat[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const length = Math.hypot(dx, dy);
    const share = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length ** 2)) : 0;
    const off = Math.hypot(ax + share * dx, ay + share * dy);
    if (off < best) [best, along] = [off, gone + share * length];
    gone += length;
  }
  return { off: best, share: gone ? along / gone : 0 };
}

/** The place on a street nearest to a [lon, lat], as { road, share, off }, or null. */
export function streetNear(roads, place, within = STREET_M) {
  const { to } = flatAround(place);
  let [best, found] = [within, null];
  for (const road of roads) {
    if (road.kind === MOTORWAY || Math.hypot(...to(road.line[0])) - road.metres * 1.01 > best) continue;
    const { off, share } = nearestOn(road.line.map(to));
    if (off < best) [best, found] = [off, { road, share, off }];
  }
  return found;
}

/** A line from one share of its length to another, backwards where `until` is the smaller. */
export function partOf({ line, metres }, from, until) {
  const [low, high] = [Math.min(from, until) * metres, Math.max(from, until) * metres];
  const out = [];
  let gone = 0;
  const at = (a, b, length, wanted) => {
    const share = length ? (wanted - gone) / length : 0;
    return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
  };
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1], line[i]];
    const length = metresBetween(a, b);
    if (!out.length && gone + length >= low) out.push(at(a, b, length, low));
    if (out.length && gone + length >= high) {
      out.push(at(a, b, length, high));
      break;
    }
    if (out.length) out.push(b);
    gone += length;
  }
  return from <= until ? out : out.reverse();
}

/** The smallest first: a heap of [number, thing]. */
function queue() {
  const items = [];
  return {
    get size() { return items.length; },
    push(item) {
      let i = items.push(item) - 1;
      while (i) {
        const up = (i - 1) >> 1;
        if (items[up][0] <= item[0]) break;
        items[i] = items[up];
        i = up;
      }
      items[i] = item;
    },
    pop() {
      const [top, last] = [items[0], items.pop()];
      if (!items.length) return top;
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= items.length) break;
        if (down + 1 < items.length && items[down + 1][0] < items[down][0]) down += 1;
        if (items[down][0] >= last[0]) break;
        items[i] = items[down];
        i = down;
      }
      items[i] = last;
      return top;
    },
  };
}

/**
 * The quickest way to `fire` (of streetNear) from anywhere. Returns a function that takes another place of streetNear
 * and gives { seconds, parts: [{ road, from, until, slow }] }, or null where there is no way. `slow` says that a part ends at
 * a junction with a road that carries traffic.
 */
export function waysTo(roads, fire, speeds) {
  const meeting = new Map();
  for (const road of roads) {
    for (const end of road.kind <= CROSSING ? [road.from, road.to] : []) {
      if (meeting.has(end)) meeting.get(end).push(road);
      else meeting.set(end, [road]);
    }
  }
  const cost = ({ kind, metres }) => (metres * 3.6) / speeds[kind];
  const into = new Map();
  const add = (end, road, forward) => {
    if (into.has(end)) into.get(end).push([road, forward]);
    else into.set(end, [[road, forward]]);
  };
  for (const road of roads) {
    add(road.to, road, true);
    if (road.both) add(road.from, road, false);
  }
  const seconds = new Map();
  const next = new Map();
  const waiting = queue();
  const reach = (junction, time, step) => {
    if (time >= (seconds.get(junction) ?? Infinity)) return;
    seconds.set(junction, time);
    next.set(junction, step);
    waiting.push([time, junction]);
  };
  reach(fire.road.from, fire.share * cost(fire.road), { road: fire.road, from: 0, until: fire.share });
  if (fire.road.both) reach(fire.road.to, (1 - fire.share) * cost(fire.road), { road: fire.road, from: 1, until: fire.share });
  while (waiting.size) {
    const [time, junction] = waiting.pop();
    if (time > seconds.get(junction)) continue;
    for (const [road, forward] of into.get(junction) ?? []) {
      const step = { road, from: forward ? 0 : 1, until: forward ? 1 : 0, then: junction };
      reach(forward ? road.from : road.to, time + cost(road), step);
    }
  }
  return (start) => {
    const { road, share } = start;
    const ways = [[(1 - share) * cost(road) + (seconds.get(road.to) ?? Infinity), 1, road.to]];
    if (road.both) ways.push([share * cost(road) + (seconds.get(road.from) ?? Infinity), 0, road.from]);
    if (road === fire.road && (road.both || share <= fire.share)) ways.push([Math.abs(share - fire.share) * cost(road), fire.share, null]);
    const [time, until, first] = ways.reduce((best, way) => (way[0] < best[0] ? way : best));
    if (!Number.isFinite(time)) return null;
    const steps = [{ road, from: share, until, then: first ?? undefined }];
    while (steps.at(-1).then !== undefined) steps.push(next.get(steps.at(-1).then));
    const parts = steps.map(({ road: own, from, until: end, then }, i) => ({
      road: own, from, until: end,
      slow: then !== undefined && (meeting.get(then) ?? []).some((other) => other !== own && other !== steps[i + 1].road && other.name !== own.name),
    }));
    return { seconds: time, parts };
  };
}
