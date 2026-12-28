import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hold } from '../uk/mapData';

const FAILED = 'The signs for fire stations could not load.';

/** The signs, on unless ?signs=0, and asked for once `wanted`: they come after the map itself. */
export function useSites({ entry, update, wanted }) {
  const on = entry.signs !== '0';
  const file = useApiResource(wanted ? '/data/city3d/sites.geojson' : null, FAILED, { external: true });
  const data = file.data?.features ? file.data : null;
  const url = useMemo(() => data && hold('signs', data), [data]);
  return {
    on,
    status: file.status === 'ready' && !data ? 'error' : file.status,
    data,
    retry: file.retry,
    mapState: on ? url : null,
    setOn: (shown) => update({ signs: shown ? null : '0' }),
  };
}
