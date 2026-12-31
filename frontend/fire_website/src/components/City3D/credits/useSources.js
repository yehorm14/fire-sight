import { createContext, useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { LIVE_SOURCES } from './liveSources';
import { BURNT_SOURCE, LONDON_SOURCE, UK_SOURCE, WARNINGS_SOURCE, ZONES_SOURCE } from './ukSource';

export const SourcesContext = createContext(LIVE_SOURCES);

const FAILED = 'A source record could not load.';
const useRecord = (id, folder = 'city3d') => {
  const { data } = useApiResource(`/data/${folder}/sources/${id}.json`, FAILED, { external: true });
  return data?.title ? data : null;
};

// The fire record's date is the day SFRS published the counts. Beside a forecast year, "Date" would read as the forecast's.
export const dateLabel = (id) => (id === 'fires' ? 'SFRS counts published' : 'Date');

/** Source records by layer: the committed `sources/*.json` plus the UK scores and the live services. */
export function useSources() {
  const buildings = useRecord('buildings');
  const terrain = useRecord('terrain');
  const contours = useRecord('contours');
  const fires = useRecord('fires');
  const floods = useRecord('floods');
  const wardsText = useRecord('wards_text');
  const sites = useRecord('sites');
  const trafficFlow = useRecord('traffic_flow');
  const ukCars = useRecord('cars', 'moving');
  const ukPeople = useRecord('people', 'moving');
  const peopleFlow = useRecord('people_flow');
  const arrivals = useRecord('arrivals');
  const engines = useRecord('engines', 'engines');
  const hours = useRecord('hours');
  const water = useRecord('water', 'water');
  const hydrants = useRecord('hydrants', 'water');
  const places = useRecord('places', 'places');
  const residents = useRecord('residents');
  const residentsEw = useRecord('residents', 'residents');
  return useMemo(() => ({
    ...Object.fromEntries(Object.entries({ buildings, terrain, contours, fires, floods, wards_text: wardsText, sites, water, hydrants, places, residents, residents_ew: residentsEw, traffic_flow: trafficFlow, uk_cars: ukCars, uk_people: ukPeople, people_flow: peopleFlow, arrivals, engines, hours }).filter(([, record]) => record)),
    uk_risk: UK_SOURCE,
    london_buildings: LONDON_SOURCE,
    flood_zones: ZONES_SOURCE,
    flood_warnings: WARNINGS_SOURCE,
    burnt_ground: BURNT_SOURCE,
    ...LIVE_SOURCES,
  }), [buildings, terrain, contours, fires, floods, wardsText, sites, water, hydrants, places, residents, residentsEw, trafficFlow, ukCars, ukPeople, peopleFlow, arrivals, engines, hours]);
}
