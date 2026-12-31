import { ORDERS, timesFor } from '../arrivals/arrivals';
import { ordersOf } from '../arrivals/cityArrivals';
import { driveAlong } from './drive';
import { onDuty, stationsNear, streetNear, waysTo } from './roads';

/** Two engines, or one where no more is known of, on their way to a fire (docs/ARRIVALS.md). Nothing here fetches or knows the map. */
const STATION_M = 600;
/** Nobody gets out of a station sooner. */
const QUICKEST_CREW_S = 20;

/** The `most` engines that are there soonest, as [{ station, way, extra }]. */
function soonest(roads, stations, fire, speeds, model, most) {
  const from = waysTo(roads, fire, speeds);
  return stations.flatMap((station) => {
    const start = streetNear(roads, station.door ?? station.at, STATION_M);
    const way = start && from(start);
    if (!way) return [];
    const extra = station.crew === 'full-time' ? 0 : model.on_call_s;
    return Array.from({ length: Math.min(2, station.engines) }, () => ({ station, way, extra }));
  }).sort((a, b) => a.way.seconds + a.extra - b.way.seconds - b.extra).slice(0, most);
}

/**
 * What happens after a fire breaks out at `place`, in seconds from the 999 call:
 * { at, off, street, sent, engines: [{ order, station, crew, leaves, arrives, low, high, drive }], ends }, or null where no
 * engine can drive. `region` and `index` are of index.json, `roads` are the roads around, of readTile.
 */
export function simulate({ index, region, roads, place, moment }) {
  const fire = streetNear(roads, place);
  if (!fire) return null;
  const model = index.models[region.model];
  const speeds = index.speeds_kmh;
  const cell = moment.hour + (moment.day === 'weekend' ? 24 : 0);
  const engines = soonest(roads, stationsNear(onDuty(region, moment.hour), place), fire, speeds, model, ordersOf(region).length).map(({ station, way, extra }, i) => {
    const { low, usual, high } = timesFor(model, ORDERS[i].id, moment, way.seconds + extra);
    const onTheRoad = model.lines.first['0.5'][1] * model.slower[cell] * (model.lost_s + way.seconds);
    const drive = driveAlong(way.parts, speeds, Math.min(onTheRoad, usual - model.call_s - QUICKEST_CREW_S));
    return {
      order: ORDERS[i].id, station: station.name, crew: station.crew, leaves: usual - drive.seconds, arrives: usual, low, high, drive: { ...drive, way: way.seconds + extra },
    };
  });
  if (!engines.length) return null;
  return {
    at: engines[0].drive.at(Infinity).place, off: fire.off, street: fire.road.name, sent: model.call_s, engines,
    ends: Math.max(...engines.map(({ arrives }) => arrives)),
  };
}

/** What an engine does at `time`: { state: 'called' | 'crew' | 'driving' | 'there', place, heading, kmh, left, road }. */
export function engineAt({ sent }, { leaves, arrives, drive }, time) {
  const state = time >= arrives ? 'there' : time >= leaves ? 'driving' : time >= sent ? 'crew' : 'called';
  return { state, ...drive.at(time - leaves) };
}

/** "4:05", minutes and seconds. */
export const clock = (seconds) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};
