import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hold } from '../uk/mapData';
import { LIMITS, driveWithin, nearestStretch, reachShapes, readArrivals, shareWithin, shiftOf, whoComes } from './arrivals';

const FAILED = 'The arrival times could not load.';

/**
 * How far fire engines get, off until ?reach=now-first and the like. The file is asked for once it is on, or once
 * `wanted` for one street. `mapState` is { shapes, limits }, the limits being drives in seconds.
 */
export function useArrivals({ entry, update, moment, wanted }) {
  const on = Boolean(entry.reach);
  const [plan, order] = (entry.reach ?? 'now-first').split('-');
  const file = useApiResource(on || wanted ? '/data/city3d/arrivals.json' : null, FAILED, { external: true });
  const data = useMemo(() => (file.data?.stretches || !file.data?.stations ? null : readArrivals(file.data)), [file.data]);
  const dayShift = shiftOf(plan, moment);
  const shapes = useMemo(() => (on && data ? reachShapes(data, plan, order, dayShift) : null), [on, data, plan, order, dayShift]);
  const { hour, day } = moment;
  const shares = useMemo(() => shapes && shareWithin(shapes, data.model, order, { hour, day }), [shapes, data, order, hour, day]);
  const mapState = useMemo(() => shapes && {
    shapes: hold('reach', shapes), limits: LIMITS.map((minutes) => driveWithin(data.model, order, { hour, day }, minutes)),
  }, [shapes, data, order, hour, day]);
  /** A card asks for the same place at every drawing. */
  const nearest = useMemo(() => {
    const known = new WeakMap();
    return (place) => {
      if (!known.has(place)) known.set(place, nearestStretch(data, place));
      return known.get(place);
    };
  }, [data]);
  const choose = (next) => update({ reach: `${next.plan ?? plan}-${next.order ?? order}` });
  return {
    on, plan, order, moment, data, shares, mapState,
    status: file.status === 'ready' && !data ? 'error' : file.status,
    retry: file.retry,
    setOn: (shown) => update({ reach: shown ? `${plan}-${order}` : null }),
    choosePlan: (id) => choose({ plan: id }),
    chooseOrder: (id) => choose({ order: id }),
    /** { stretch, now, after, changes } for a [lon, lat], or null outside the city and until the file has loaded. */
    at: (place) => {
      const stretch = data && place && nearest(place);
      return stretch ? { stretch, ...whoComes(data, stretch, moment) } : null;
    },
  };
}
