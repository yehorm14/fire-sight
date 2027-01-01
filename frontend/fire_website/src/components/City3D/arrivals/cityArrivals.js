import { CITIES } from '../cities';
import { atNight, readTile, regionAt } from '../engines/roads';
import { plain } from '../find/plain';
import { metresBetween } from '../shape';
import { LETTERS, LIMITS, ORDERS, driveWithin, timesFor } from './arrivals';

/** The arrival times of the cities other than Glasgow, from the road files of docs/ARRIVALS.md. Nothing here fetches or knows the map. */
export const FAR = 'far';
const DEGREES = 1e5;

/** The region of a [lon, lat] whose streets say which engines are soonest, or null. Glasgow has a file of its own. */
export function coveredAt(index, place) {
  const region = index && regionAt(index, place);
  return region?.within ? region : null;
}

/** What the times of a region rest on: London's own trips, Scotland's correction, the averages of the fire service, or, 'elsewhere', trips in other cities alone. */
export const basisOf = ({ model, basis }) => basis ?? (['london', 'scotland'].includes(model) ? model : 'england');

/** The engines that can be told of: not the second where nobody publishes how many each station has. */
export const ordersOf = (region) => (region?.first_only ? ORDERS.slice(0, 1) : ORDERS);
export const FIRST_ONLY = 'Only the first engine is shown, as the fire service does not publish how many engines each station has.';

/** The city of a [lon, lat] whose fire service publishes neither the crews nor the engines of its stations, by name, or null. */
export function unpublishedAt([lon, lat]) {
  const { name, box: [west, south, east, north] } = CITIES.find(({ id }) => id === 'belfast');
  return lon >= west && lon <= east && lat >= south && lat <= north ? name : null;
}

/** The region's files that a box [west, south, east, north] touches. A street that starts in a file may end in the next. */
export function filesIn({ tiles }, [width, height], [west, south, east, north]) {
  return tiles.filter((name) => {
    const [x, y] = name.split('_').map(Number);
    return x * width <= east && (x + 1) * width >= west && y * height <= north && (y + 1) * height >= south;
  });
}

/** The two engines of a street, from the number of their set and where their times start. */
const enginesOf = (file, set, times, start) => file.sets[set - 1].map((station, k) => ({ station, drive: times[start + k] }));

/** What is different at night, by the number of the street in the file. */
function nightOf(file) {
  const found = new Map();
  let street = 0;
  file.night?.street.forEach((step, i) => {
    street += step;
    found.set(street, enginesOf(file, file.night.set[i], file.night.times, 2 * i));
  });
  return found;
}

/**
 * The streets of a file that have a time, as [{ id, name, line, metres, engines, night }]. `engines` are [{ station, drive }], the
 * soonest first, and `night` the same for the hours at which some crews are away.
 */
export function readStreets(file, tileName, size) {
  let time = 0;
  const night = nightOf(file);
  return readTile(file, tileName === FAR ? '0_0' : tileName, size).flatMap(({ name, line, metres }, i) => {
    if (!file.set[i]) return [];
    const engines = enginesOf(file, file.set[i], file.times, time);
    time += engines.length;
    return [{ id: `${tileName}/${i}`, name, line, metres, engines, night: night.get(i) ?? engines }];
  });
}

/** Every street with the drive of its first or second engine, by day or at `night`, for the map. */
export const cityShapes = (streets, order, night = false) => ({
  type: 'FeatureCollection',
  features: streets.map(({ id, line, ...by }) => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: line },
    properties: { id, drive: by[night ? 'night' : 'engines'][ORDERS.findIndex((item) => item.id === order)].drive },
  })),
});

/** The percent of all the city's streets, by length, that an engine usually reaches within each of LIMITS. */
export function cityShares(region, binSeconds, model, order, moment) {
  const bins = (atNight(region, moment.hour) ? region.within_night : region.within)[order];
  const total = bins.reduce((sum, metres) => sum + metres, 0);
  return LIMITS.map((minutes) => {
    const limit = driveWithin(model, order, moment, minutes);
    return Math.round((bins.reduce((sum, metres, i) => sum + ((i + 0.5) * binSeconds <= limit ? metres : 0), 0) / total) * 100);
  });
}

/** Who comes to a street at an hour, as `now` of whoComes, without the second engine where it is not known. */
export function cityEngines(region, model, street, moment) {
  const engines = atNight(region, moment.hour) ? street.night : street.engines;
  return Object.fromEntries(ordersOf(region).map(({ id }, i) => [
    id, { station: region.stations[engines[i].station].name, ...timesFor(model, id, moment, engines[i].drive) },
  ]));
}

/** A box this many metres around a [lon, lat]. */
export function boxAround([lon, lat], metres) {
  const across = metres / metresBetween([lon, lat], [lon + 1, lat]);
  const up = metres / metresBetween([lon, lat], [lon, lat + 1]);
  return [lon - across, lat - up, lon + across, lat + up];
}

/** names.json of docs/ARRIVALS.md as [{ name, searched, places }], each place a [lon, lat] and `searched` the name as plain.js has it. */
export function readNames({ names, sizes, points }) {
  let [point, x, y] = [0, 0, 0];
  return names.map((name, i) => ({ name, searched: plain(name), places: Array.from({ length: sizes[i] }, () => {
    x += points[point];
    y += points[point + 1];
    point += 2;
    return [x / DEGREES, y / DEGREES];
  }) }));
}

/** The streets whose name holds what was typed, as [{ name, at, metres }]: that very name first, then those that begin with it, and the nearest to `centre` first in each. */
export function namedNear(names, typed, centre, most = 10) {
  const wanted = plain(typed);
  if (wanted.length < LETTERS) return [];
  return names.flatMap(({ name, searched, places }) => {
    const found = searched.indexOf(wanted);
    if (found < 0) return [];
    const rank = found > 0 ? 2 : Number(searched !== wanted);
    return places.map((at) => ({ name, at, metres: metresBetween(at, centre), rank }));
  }).sort((a, b) => a.rank - b.rank || a.metres - b.metres).slice(0, most).map(({ name, at, metres }) => ({ name, at, metres }));
}
