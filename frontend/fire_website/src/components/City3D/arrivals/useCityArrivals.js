import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { atNight } from '../engines/roads';
import { hold } from '../uk/mapData';
import { useFilesByCode } from '../uk/useUkFiles';
import { LIMITS, driveWithin, stretchFinder } from './arrivals';
import { FAR, basisOf, boxAround, cityEngines, cityShapes, cityShares, coveredAt, filesIn, ordersOf, readStreets, unpublishedAt } from './cityArrivals';

export const FAILED = 'The arrival times could not load.';
export const FOLDER = '/data/engines';
/** From further out only the main roads show, from one file. */
const ALL_STREETS_ZOOM = 12;
/** From further out the page is about the country, not a city. */
export const CITY_ZOOM = 9;
/** Streets are looked for this far around a pressed place, as nearestStretch does. */
const AROUND_M = 250;
const NOWHERE = [];

/**
 * How far fire engines get in a city other than Glasgow: the same as useArrivals, without `plan`, since no station there is about to change.
 * `region` is the one of the map, { zoom, box, centre, middle }, `place` a [lon, lat] that a card is open for. `city` is what the map shows, and `unpublished` names a city that cannot have times.
 */
export function useCityArrivals({ entry, update, moment, region, place, hidden }) {
  const on = Boolean(entry.reach) && !hidden;
  const [plan, chosen] = (entry.reach ?? 'now-first').split('-');
  const file = useApiResource(!hidden && (on || place) ? `${FOLDER}/index.json` : null, FAILED, { external: true });
  const index = file.data?.regions ? file.data : null;
  const city = useMemo(() => (on && region.zoom >= CITY_ZOOM ? coveredAt(index, region.centre) ?? coveredAt(index, region.middle ?? region.centre) : null), [on, region, index]);
  const order = ordersOf(city).some(({ id }) => id === chosen) ? chosen : 'first';
  const placed = useMemo(() => (place && !hidden ? coveredAt(index, place) : null), [index, place, hidden]);
  const near = region.zoom >= ALL_STREETS_ZOOM;
  const shown = useMemo(() => {
    if (!city) return NOWHERE;
    return (near ? filesIn(city, index.tile, region.box) : [FAR]).map((name) => `${city.id}/${name}`);
  }, [city, near, index, region]);
  const around = useMemo(
    () => (placed ? filesIn(placed, index.tile, boxAround(place, AROUND_M)).map((name) => `${placed.id}/${name}`) : NOWHERE),
    [placed, index, place],
  );
  const wanted = useMemo(() => [...new Set([...around, ...shown])], [around, shown]);
  const read = useMemo(() => async (code, signal) => {
    const response = await fetch(`${FOLDER}/${code}.json`, { signal });
    if (!response.ok) throw new Error(`${code} could not load.`);
    return readStreets(await response.json(), code.split('/')[1], index.tile);
  }, [index]);
  const { files, failed, retry } = useFilesByCode(index ? FOLDER : null, wanted, read);

  const loaded = shown.filter((code) => files.has(code)).join();
  const model = city && index.models[city.model];
  const { hour, day } = moment;
  const night = Boolean(city) && atNight(city, hour);
  const shapes = useMemo(() => (loaded ? cityShapes(loaded.split(',').flatMap((code) => files.get(code)), order, night) : null), [loaded, files, order, night]);
  const mapState = useMemo(() => shapes && model && {
    shapes: hold('reach', shapes), limits: LIMITS.map((minutes) => driveWithin(model, order, { hour, day }, minutes)),
  }, [shapes, model, order, hour, day]);
  const shares = useMemo(() => city && cityShares(city, index.bin_s, model, order, { hour, day }), [city, index, model, order, hour, day]);

  const ready = around.length > 0 && around.every((code) => files.has(code));
  const nearest = useMemo(() => (ready ? stretchFinder({ stretches: around.flatMap((code) => files.get(code)) }) : null), [ready, around, files]);
  const lost = file.status === 'error' || (file.status === 'ready' && !index);
  const waiting = file.status === 'loading' || wanted.some((code) => !files.has(code));
  const status = () => {
    if (lost || failed) return 'error';
    if (waiting) return 'loading';
    return wanted.length ? 'ready' : 'idle';
  };
  return {
    on, plan, order, moment, shares, mapState, city, far: region.zoom < CITY_ZOOM, unpublished: unpublishedAt(region.centre), data: null, status: status(),
    retry: () => {
      if (lost) file.retry();
      retry();
    },
    setOn: (value) => update({ reach: value ? `now-${chosen}` : null }),
    chooseOrder: (id) => update({ reach: `${plan}-${id}` }),
    /** { stretch, now, basis } for the `place` of the card, where `basis` is of basisOf. */
    at: (asked) => {
      const stretch = asked && nearest?.(asked);
      return stretch ? { stretch, now: cityEngines(placed, index.models[placed.model], stretch, moment), basis: basisOf(placed) } : null;
    },
  };
}
