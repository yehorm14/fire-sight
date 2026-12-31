const LIVE_DATE = 'read live when you open the page';
const AGE_UNKNOWN = 'This page does not know how old the map data is.';

// Services read at run time, so they have no committed source record.
export const LIVE_SOURCES = {
  openstreetmap: {
    id: 'openstreetmap', title: 'OpenStreetMap copyright and licence', publisher: 'OpenStreetMap contributors',
    licence: 'ODbL 1.0', licence_url: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: '© OpenStreetMap contributors', source_url: 'https://www.openstreetmap.org/copyright', source_date: LIVE_DATE,
    limits: ['Volunteers make this data, so it may be incomplete, wrong or out of date.', AGE_UNKNOWN],
  },
  openmaptiles: {
    id: 'openmaptiles', title: 'OpenMapTiles website', publisher: 'OpenMapTiles',
    licence: 'CC BY 4.0', licence_url: 'https://creativecommons.org/licenses/by/4.0/',
    attribution: '© OpenMapTiles', source_url: 'https://openmaptiles.org/', source_date: LIVE_DATE,
    limits: ['The tiles keep only part of the OpenStreetMap detail, so features can be missing or simplified.', AGE_UNKNOWN],
  },
  openfreemap: {
    id: 'openfreemap', title: 'OpenFreeMap website', publisher: 'OpenFreeMap',
    licence: 'ODbL 1.0 data', licence_url: 'https://openfreemap.org/',
    attribution: 'Served by OpenFreeMap', source_url: 'https://openfreemap.org/', source_date: LIVE_DATE,
    limits: ['This is an outside service, so streets and names can be slow to appear or missing.', AGE_UNKNOWN],
  },
};
