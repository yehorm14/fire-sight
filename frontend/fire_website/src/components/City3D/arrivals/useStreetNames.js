import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { coveredAt, namedNear, readNames, unpublishedAt } from './cityArrivals';
import { CITY_ZOOM, FAILED, FOLDER } from './useCityArrivals';

/**
 * The streets of the city in the middle of the map by name, outside Glasgow, asked for once `wanted`. `where` names the region, and is
 * null where there is none. `region` is of the map, { zoom, centre }.
 */
export function useStreetNames({ wanted, region: { zoom, centre } }) {
  const far = zoom < CITY_ZOOM;
  const list = useApiResource(wanted ? `${FOLDER}/index.json` : null, FAILED, { external: true });
  const region = !far && list.data?.regions ? coveredAt(list.data, centre) : null;
  const file = useApiResource(wanted && region ? `${FOLDER}/${region.id}/names.json` : null, 'The streets could not load.', { external: true });
  const names = useMemo(() => (file.data?.names ? readNames(file.data) : null), [file.data]);
  const asked = region ? file : list;
  return {
    status: asked.status === 'ready' && region && !names ? 'error' : asked.status,
    retry: asked.retry,
    where: region ? region.area ?? region.name : null,
    far,
    unpublished: unpublishedAt(centre),
    find: (typed) => (names ? namedNear(names, typed, centre) : []),
  };
}
