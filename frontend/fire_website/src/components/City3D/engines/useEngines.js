import { useEffect, useMemo, useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import { useMedia } from '../../glass/useMedia';
import { hold } from '../uk/mapData';
import { createClock } from './clock';
import { formatFire, parseFire } from './fire';
import { onDuty, regionAt, stationsNear, tilesAround } from './roads';
import { simulate } from './simulation';
import { useRoads } from './useRoads';

const FAILED = 'The streets for the simulation could not load.';
/** The last engine is seen to stand at the fire before the clock stops. */
const AFTER_S = 15;

const routesOf = ({ engines }) => ({
  type: 'FeatureCollection',
  features: engines.map(({ order, drive }) => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: drive.line }, properties: { order },
  })),
});

/**
 * A fire that somebody starts (?fire=lat,lon), and the two engines that drive to it at the hour of `moment`.
 * With `wanted` it is made ready to say which places it `reaches`. `mapState` is { placing, fire, result, clock, routes, still } or null while there is none and none is being placed.
 */
export function useEngines({ entry, update, moment, wanted: asked = false }) {
  const [placing, setPlacing] = useState(false);
  const place = useMemo(() => parseFire(entry.fire), [entry.fire]);
  const on = placing || place !== null;
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const file = useApiResource(on || asked ? '/data/engines/index.json' : null, FAILED, { external: true });
  const index = file.data?.regions ? file.data : null;
  const region = useMemo(() => (index && place ? regionAt(index, place) : null), [index, place]);
  const { hour, day } = moment;
  const wanted = useMemo(() => region && {
    region: region.id, size: index.tile, names: tilesAround(region, index.tile, [place, ...stationsNear(onDuty(region, hour), place).map(({ at }) => at)]),
  }, [index, region, place, hour]);
  const { status, roads, retry } = useRoads(wanted);
  const result = useMemo(
    () => (roads && region ? simulate({ index, region, roads, place, moment: { hour, day } }) : null),
    [index, region, roads, place, hour, day],
  );
  const clock = useMemo(() => result && createClock(result.ends + AFTER_S, { playing: !still }), [result, still]);
  useEffect(() => () => clock?.stop(), [clock]);
  const routes = useMemo(() => result && hold('engines', routesOf(result)), [result]);
  const mapState = useMemo(() => (on ? { placing, fire: place, result, clock, routes, still } : null), [on, placing, place, result, clock, routes, still]);

  const indexStatus = file.status === 'ready' && !index ? 'error' : file.status;
  const known = () => {
    if (indexStatus !== 'ready') return indexStatus;
    if (!place) return 'idle';
    if (!region) return 'outside';
    return status === 'ready' && !result ? 'nowhere' : status;
  };
  return {
    on, placing, place, region, result, clock, still, mapState,
    /** 'idle', 'loading', 'error', 'ready', 'outside' the cities that are covered, or 'nowhere' near a street. */
    status: known(),
    error: FAILED,
    retry: indexStatus === 'error' ? file.retry : retry,
    regions: index?.regions ?? null,
    model: region ? index.models[region.model] : null,
    /** Whether a fire can be simulated at a place, once that is known. */
    reaches: (at) => Boolean(index && regionAt(index, at)),
    begin: () => setPlacing(true),
    start: (at) => {
      setPlacing(false);
      update({ fire: formatFire(at) });
    },
    cancel: () => setPlacing(false),
    close: () => {
      setPlacing(false);
      update({ fire: null });
    },
  };
}
