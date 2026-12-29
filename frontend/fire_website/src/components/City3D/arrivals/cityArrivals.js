import { readTile, regionAt } from '../engines/roads';
import { metresBetween } from '../shape';
import { LIMITS, ORDERS, driveWithin, timesFor } from './arrivals';

/** The arrival times of the cities other than Glasgow, from the road files of docs/ARRIVALS.md. Nothing here fetches or knows the map. */
export const FAR = 'far';

/** The region of a [lon, lat] whose streets say which engines are soonest, or null. Glasgow has a file of its own. */
export function coveredAt(index, place) {
  const region = index && regionAt(index, place);
  return region?.within ? region : null;
}

/** The region's files that a box [west, south, east, north] touches. A street that starts in a file may end in the next. */
export function filesIn({ tiles }, [width, height], [west, south, east, north]) {
  return tiles.filter((name) => {
    const [x, y] = name.split('_').map(Number);
    return x * width <= east && (x + 1) * width >= west && y * height <= north && (y + 1) * height >= south;
  });
}

/** The streets of a file that have a time, as [{ id, name, line, metres, engines: [{ station, drive }] }], the soonest engine first. */
export function readStreets(file, tileName, size) {
  let time = 0;
  return readTile(file, tileName === FAR ? '0_0' : tileName, size).flatMap(({ name, line, metres }, i) => {
    if (!file.set[i]) return [];
    const engines = file.sets[file.set[i] - 1].map((station, k) => ({ station, drive: file.times[time + k] }));
    time += engines.length;
    return [{ id: `${tileName}/${i}`, name, line, metres, engines }];
  });
}

/** Every street with the drive of its first or second engine, for the map. */
export const cityShapes = (streets, order) => ({
  type: 'FeatureCollection',
  features: streets.map(({ id, line, engines }) => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: line },
    properties: { id, drive: engines[ORDERS.findIndex((item) => item.id === order)].drive },
  })),
});

/** The percent of all the city's streets, by length, that an engine usually reaches within each of LIMITS. */
export function cityShares({ within }, binSeconds, model, order, moment) {
  const bins = within[order];
  const total = bins.reduce((sum, metres) => sum + metres, 0);
  return LIMITS.map((minutes) => {
    const limit = driveWithin(model, order, moment, minutes);
    return Math.round((bins.reduce((sum, metres, i) => sum + ((i + 0.5) * binSeconds <= limit ? metres : 0), 0) / total) * 100);
  });
}

/** Who comes to a street at an hour, as `now` of whoComes. */
export const cityEngines = ({ stations }, model, { engines }, moment) => Object.fromEntries(ORDERS.map(({ id }, i) => [
  id, { station: stations[engines[i].station].name, ...timesFor(model, id, moment, engines[i].drive) },
]));

/** A box this many metres around a [lon, lat]. */
export function boxAround([lon, lat], metres) {
  const across = metres / metresBetween([lon, lat], [lon + 1, lat]);
  const up = metres / metresBetween([lon, lat], [lon, lat + 1]);
  return [lon - across, lat - up, lon + across, lat + up];
}
