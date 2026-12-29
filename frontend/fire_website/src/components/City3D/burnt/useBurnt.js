import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hold } from '../uk/mapData';
import { BURNT_URL, largestFires } from './burnt';

const EXTERNAL = { external: true };

/** Burnt ground in Scotland since 2018, with ?burnt=1. Nothing is downloaded while it is off. `picked` is the id of the one on the card. */
export function useBurnt({ entry, update, picked }) {
  const on = entry.burnt === '1';
  const { data, status, retry } = useApiResource(on ? BURNT_URL : null, 'The burnt ground could not load.', EXTERNAL);
  const shapes = on && Array.isArray(data?.features) ? data : null;
  const url = useMemo(() => shapes && hold('burnt-ground', shapes), [shapes]);
  const fires = useMemo(() => shapes && largestFires(shapes), [shapes]);
  const mapState = useMemo(() => (url ? { url, picked } : null), [url, picked]);
  return {
    on,
    status: shapes ? 'ready' : data || status === 'error' ? 'error' : 'loading',
    fires,
    mapState,
    retry,
    setOn: (shown) => update({ burnt: shown ? '1' : null }),
  };
}
