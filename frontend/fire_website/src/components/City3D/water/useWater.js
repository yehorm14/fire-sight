import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hold } from '../uk/mapData';
import { reachShapes } from './water';

const EXTERNAL = { external: true };

/** Hydrants and open water, with ?water=1. Nothing is asked for while it is off. `picked` is the id of the water on the card. */
export function useWater({ entry, update, picked }) {
  const on = entry.water === '1';
  const accessFile = useApiResource(on ? '/data/water/access.json' : null, 'The open water could not load.', EXTERNAL);
  const hydrantFile = useApiResource(on ? '/data/water/hydrants.geojson' : null, 'The hydrants could not load.', EXTERNAL);
  const access = accessFile.data?.places && accessFile.data.waters ? accessFile.data : null;
  const hydrants = hydrantFile.data?.features ? hydrantFile.data : null;
  const reachesUrl = useMemo(() => access && hold('water-reaches', reachShapes(access)), [access]);
  const hydrantsUrl = useMemo(() => hydrants && hold('hydrants', hydrants), [hydrants]);
  const mapState = useMemo(
    () => (on ? { reaches: reachesUrl, hydrants: hydrantsUrl, picked } : null),
    [on, reachesUrl, hydrantsUrl, picked],
  );
  const status = (file, data) => (file.status === 'ready' && !data ? 'error' : file.status);
  return {
    on,
    access,
    accessStatus: status(accessFile, access),
    retryAccess: accessFile.retry,
    hydrants,
    hydrantStatus: status(hydrantFile, hydrants),
    retryHydrants: hydrantFile.retry,
    mapState,
    setOn: (shown) => update({ water: shown ? '1' : null }),
  };
}
