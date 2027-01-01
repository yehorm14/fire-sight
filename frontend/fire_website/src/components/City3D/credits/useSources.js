import { createContext, useMemo, useState } from 'react';
import { readJson, useFilesByCode } from '../uk/useUkFiles';
import { LIVE_SOURCES } from './liveSources';
import { BURNT_SOURCE, LONDON_SOURCE, UK_SOURCE, ZONES_SOURCE } from './ukSource';

export const SourcesContext = createContext(LIVE_SOURCES);

/** The committed records by layer, each `<folder>/sources/<name>.json`. */
const RECORDS = {
  ...Object.fromEntries(['buildings', 'terrain', 'contours', 'fires', 'floods', 'wards_text', 'sites', 'traffic_flow', 'people_flow', 'arrivals', 'hours', 'residents'].map((id) => [id, ['city3d', id]])),
  uk_cars: ['moving', 'cars'], uk_people: ['moving', 'people'], engines: ['engines', 'engines'], water: ['water', 'water'], hydrants: ['water', 'hydrants'],
  places: ['places', 'places'], residents_ew: ['residents', 'residents'], find: ['find', 'find'],
};
const ALL = Object.keys(RECORDS);
const NONE = [];

async function readRecord(id, signal) {
  const [folder, name] = RECORDS[id];
  return readJson(`/data/${folder}/sources/${name}.json`, signal);
}

// The fire record's date is the day SFRS published the counts. Beside a forecast year, "Date" would read as the forecast's.
export const dateLabel = (id) => (id === 'fires' ? 'SFRS counts published' : 'Date');

/** Source records by layer: the committed ones, asked for once `wanted`, plus the UK scores and the live services. */
export function useSources(wanted) {
  const [asked, setAsked] = useState(wanted);
  if (wanted && !asked) setAsked(true);
  const { files } = useFilesByCode('/data', asked ? ALL : NONE, readRecord);
  return useMemo(() => ({
    ...Object.fromEntries([...files].filter(([, record]) => record?.title)),
    uk_risk: UK_SOURCE,
    london_buildings: LONDON_SOURCE,
    flood_zones: ZONES_SOURCE,
    burnt_ground: BURNT_SOURCE,
    ...LIVE_SOURCES,
  }), [files]);
}
