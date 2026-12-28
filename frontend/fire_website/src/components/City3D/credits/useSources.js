import { createContext, useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { LIVE_SOURCES } from './liveSources';

export const SourcesContext = createContext(LIVE_SOURCES);

const FAILED = 'A source record could not load.';
const useRecord = (id) => {
  const { data } = useApiResource(`/data/city3d/sources/${id}.json`, FAILED, { external: true });
  return data?.title ? data : null;
};

// The fire record's date is the day SFRS published the counts. Beside a forecast year, "Date" would read as the forecast's.
export const dateLabel = (id) => (id === 'fires' ? 'SFRS counts published' : 'Date');

/** Source records by layer: the committed `sources/*.json` plus the live services. */
export function useSources() {
  const buildings = useRecord('buildings');
  const terrain = useRecord('terrain');
  const contours = useRecord('contours');
  const fires = useRecord('fires');
  const floods = useRecord('floods');
  const wardsText = useRecord('wards_text');
  return useMemo(() => ({
    ...Object.fromEntries(Object.entries({ buildings, terrain, contours, fires, floods, wards_text: wardsText }).filter(([, record]) => record)),
    ...LIVE_SOURCES,
  }), [buildings, terrain, contours, fires, floods, wardsText]);
}
