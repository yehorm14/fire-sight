import { useMemo } from 'react';
import { hold } from '../uk/mapData';
import { useCells } from '../useCells';
import { hydrantShapes, joinAccess, reachShapes } from './water';

const files = (name, join, failed) => ({
  indexUrl: `/data/water/${name}/index.json`, cellUrl: (cell) => `/data/water/${name}/${cell}.json`, join, failed,
});
const ACCESS = files('access', joinAccess, 'The open water could not load.');
const HYDRANTS = files('hydrants', hydrantShapes, 'The hydrants could not load.');

/**
 * Hydrants and open water, with ?water=1. Nothing is asked for while it is off. The places on the shore and the hydrants are
 * those around `centre`. `picked` is the id of the water on the card.
 */
export function useWater({ entry, update, centre, picked }) {
  const on = entry.water === '1';
  const { data: access, status: accessStatus, retry: retryAccess } = useCells({ on, centre, ...ACCESS });
  const { data: hydrants, status: hydrantStatus, retry: retryHydrants } = useCells({ on, centre, ...HYDRANTS });
  const reachesUrl = useMemo(() => access && hold('water-reaches', reachShapes(access)), [access]);
  const hydrantsUrl = useMemo(() => hydrants && hold('hydrants', hydrants), [hydrants]);
  const mapState = useMemo(
    () => (on ? { reaches: reachesUrl, hydrants: hydrantsUrl, picked } : null),
    [on, reachesUrl, hydrantsUrl, picked],
  );
  return {
    on,
    access,
    accessStatus,
    retryAccess,
    hydrants,
    hydrantStatus,
    retryHydrants,
    mapState,
    setOn: (shown) => update({ water: shown ? '1' : null }),
  };
}
