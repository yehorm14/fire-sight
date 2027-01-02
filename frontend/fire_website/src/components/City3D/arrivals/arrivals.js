import { plain } from '../find/plain';
import { flatAround, metresBetween } from '../shape';

/** arrivals.json of docs/ARRIVALS.md: how long an engine needs to each street. Nothing here fetches or knows the map. */
export const LIMITS = [5, 8, 10];
/** The minutes between them, as in the key and on the map. */
export const BANDS = ['0–5', '5–8', '8–10', '10 or more'];
export const PLANS = [{ id: 'now', label: 'Now' }, { id: 'after', label: 'After the changes' }];
export const ORDERS = [{ id: 'first', label: 'First engine' }, { id: 'second', label: 'Second engine' }];
const [DAY_FROM, DAY_UNTIL] = [8, 18];
const DEGREES = 1e5;
/** Further than this from every street of the file a place is not in the city. */
const STREET_M = 250;
/** Less is within the rounding of the file and of the model. */
const NOTICEABLE_S = 15;
/**
 * The lines were learned in London, where hardly a street needs a longer guess than this. Drawn on, they cross: the usual time came
 * out later than the late one, and the second engine sooner than the first. So from here on all of them run side by side.
 */
const LEARNED_S = 500;

/** The file's columns as { stations, model, stretches: [{ id, name, line, metres, drives: [[station, seconds]] }], names }. */
export function readArrivals({ stations, model, names, sets, name, set, times, sizes, points }) {
  let [time, point, x, y] = [0, 0, 0, 0];
  const stretches = sizes.map((size, id) => {
    const line = [];
    for (let i = 0; i < size; i += 1) {
      x += points[point];
      y += points[point + 1];
      point += 2;
      line.push([x / DEGREES, y / DEGREES]);
    }
    const drives = sets[set[id]].map((station, i) => [station, times[time + i] * model.unit_s]);
    time += drives.length;
    const metres = line.slice(1).reduce((sum, at, i) => sum + metresBetween(line[i], at), 0);
    return { id, name: name[id] ? names[name[id] - 1] : null, line, metres, drives };
  });
  return { stations, model, names, stretches };
}

const isDayShift = ({ hour, day }) => day === 'weekday' && hour >= DAY_FROM && hour < DAY_UNTIL;

/** For each station how many engines it has and the seconds each needs beyond a full-time crew. */
function crewsAt({ stations, model }, plan, dayShift) {
  return stations.map((station) => {
    const { engines, crew, day } = station[plan];
    return { engines, extra: ((dayShift && day) || crew) === 'full-time' ? 0 : model.on_call_s };
  });
}

/** The two engines that are there soonest, as [{ station, drive }], for a crew list of crewsAt. */
function soonest({ drives }, crews) {
  return drives.flatMap(([station, seconds]) => {
    const { engines, extra } = crews[station];
    return Array.from({ length: Math.min(engines, 2) }, () => ({ station, drive: seconds + extra }));
  }).sort((a, b) => a.drive - b.drive).slice(0, 2);
}

const cellOf = ({ hour, day }) => hour + (day === 'weekend' ? 24 : 0);
const furtherSlope = ({ lines }) => lines.first['0.5'][1];

/** Seconds from the 999 call for a drive: { low, usual, high }, which one in ten beats, half do, and nine in ten do. */
export function timesFor(model, order, moment, drive) {
  const cell = cellOf(moment);
  const guess = model.leave_s[cell] + model.slower[cell] * (model.lost_s + drive);
  const beyond = furtherSlope(model) * Math.max(0, guess - LEARNED_S);
  const [low, usual, high] = ['0.1', '0.5', '0.9'].map((share) => {
    const [base, slope] = model.lines[order][share];
    return model.call_s + base + slope * Math.min(guess, LEARNED_S) + beyond;
  });
  return { low, usual, high };
}

/** The longest drive that usually ends within `minutes` of the call. */
export function driveWithin(model, order, moment, minutes) {
  const cell = cellOf(moment);
  const [base, slope] = model.lines[order]['0.5'];
  const beyond = minutes * 60 - model.call_s - base - slope * LEARNED_S;
  const guess = LEARNED_S + beyond / (beyond > 0 ? furtherSlope(model) : slope);
  return (guess - model.leave_s[cell]) / model.slower[cell] - model.lost_s;
}

/** Whether the hour matters to which engine comes: only where a crew works by day. */
export const shiftOf = (plan, moment) => plan === 'after' && isDayShift(moment);

/** Every stretch with the drive of its first or second engine, for the map. */
export function reachShapes(arrivals, plan, order, dayShift) {
  const crews = crewsAt(arrivals, plan, dayShift);
  const place = order === 'first' ? 0 : 1;
  return {
    type: 'FeatureCollection',
    features: arrivals.stretches.map((stretch) => ({
      type: 'Feature', geometry: { type: 'LineString', coordinates: stretch.line },
      properties: { id: stretch.id, metres: stretch.metres, drive: soonest(stretch, crews)[place].drive },
    })),
  };
}

/** The percent of the streets' length an engine usually reaches within each of LIMITS. */
export function shareWithin({ features }, model, order, moment) {
  const total = features.reduce((sum, { properties }) => sum + properties.metres, 0);
  return LIMITS.map((minutes) => {
    const limit = driveWithin(model, order, moment, minutes);
    const near = features.reduce((sum, { properties }) => sum + (properties.drive <= limit ? properties.metres : 0), 0);
    return Math.round((near / total) * 100);
  });
}

/** Metres from (0, 0) to a line in metres. */
function metresTo(flat) {
  return Math.min(...flat.slice(1).map(([bx, by], i) => {
    const [ax, ay] = flat[i];
    const [dx, dy] = [bx - ax, by - ay];
    const share = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + share * dx, ay + share * dy);
  }));
}

/** The stretch nearest to a [lon, lat], or null outside the city. No line comes nearer than its start less its length. */
export function nearestStretch({ stretches }, place) {
  const { to } = flatAround(place);
  let [best, found] = [STREET_M, null];
  for (const stretch of stretches) {
    if (Math.hypot(...to(stretch.line[0])) - stretch.metres * 1.01 > best) continue;
    const metres = metresTo(stretch.line.map(to));
    if (metres < best) [best, found] = [metres, stretch];
  }
  return found;
}

/** nearestStretch that remembers its answers, as a card asks for the same place at every drawing. */
export function stretchFinder(data) {
  const known = new WeakMap();
  return (place) => {
    if (!known.has(place)) known.set(place, nearestStretch(data, place));
    return known.get(place);
  };
}

/**
 * Who comes to a stretch at an hour: { now, after, changes }, the first two an { first, second } of
 * { station, low, usual, high }. `changes` holds the seconds by which each is later after the changes, 0 if hardly any.
 */
export function whoComes(arrivals, stretch, moment) {
  const [now, after] = PLANS.map(({ id }) => {
    const engines = soonest(stretch, crewsAt(arrivals, id, isDayShift(moment)));
    return Object.fromEntries(ORDERS.map(({ id: order }, i) => [order, {
      station: arrivals.stations[engines[i].station].name, ...timesFor(arrivals.model, order, moment, engines[i].drive),
    }]));
  });
  const changes = Object.fromEntries(ORDERS.map(({ id }) => {
    const later = Math.round(after[id].usual - now[id].usual);
    return [id, Math.abs(later) < NOTICEABLE_S ? 0 : later];
  }));
  return { now, after, changes };
}

/** Fewer letters fit too many streets. */
export const LETTERS = 3;

/** Street names that hold what was typed, those that begin with it first. */
export function findStreets({ names }, typed, most = 6) {
  const wanted = plain(typed);
  if (wanted.length < LETTERS) return [];
  const starts = (name) => (plain(name).startsWith(wanted) ? 0 : 1);
  return names.filter((name) => plain(name).includes(wanted)).sort((a, b) => starts(a) - starts(b) || a.localeCompare(b)).slice(0, most);
}

/** A stretch near the middle of each street of that name: the city has several Church Streets. */
export function stretchesOf({ stretches }, name) {
  const APART_M = 600;
  const groups = [];
  for (const stretch of stretches.filter((item) => item.name === name)) {
    const near = groups.filter((group) => group.some(({ line }) => metresBetween(line[0], stretch.line[0]) < APART_M));
    for (const group of near) groups.splice(groups.indexOf(group), 1);
    groups.push([...near.flat(), stretch]);
  }
  return groups.map((group) => group[Math.floor(group.length / 2)]);
}

/** Every place of the streets whose name holds what was typed, as [{ name, at }]. */
export const streetsNamed = (data, typed) => findStreets(data, typed).flatMap((name) => stretchesOf(data, name).map((stretch) => ({ name, at: placeOf(stretch) })));

export const placeOf = ({ line }) => line[Math.floor(line.length / 2)];

export const minutesText = (seconds) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
};

/** "about 40 seconds later", to the nearest five: the model knows no better. */
export function changeText(seconds) {
  if (!seconds) return 'about the same';
  const size = Math.round(Math.abs(seconds) / 5) * 5;
  const text = size < 90 ? `${size} seconds` : `${(size / 60).toFixed(1).replace('.0', '')} minutes`;
  return `about ${text} ${seconds > 0 ? 'later' : 'sooner'}`;
}

/** The name of a street pressed on the map or found by name. */
export const streetName = (arrivals, { name, id, at }) => name ?? arrivals.data?.stretches[id]?.name ?? arrivals.at(at)?.stretch.name ?? 'Street without a name';
