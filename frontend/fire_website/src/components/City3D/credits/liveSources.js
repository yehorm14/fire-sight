const OGL = 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/';
const LIVE_DATE = 'read live when you open the page';
const AGE_UNKNOWN = 'This page does not know how old the map data is.';
// The council's own listing of the feed, which states the licence (checked 2026-12-23).
const TRAFFIC_LISTING = 'https://open-data-design-glasgowgis.hub.arcgis.com/documents/a3f0b3d4ec154dca9771e0fa4ede23ca';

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
  traffic: {
    id: 'traffic', title: 'Traffic API: real time movement', publisher: 'Glasgow City Council',
    licence: 'Open Government Licence v3.0', licence_url: OGL,
    attribution: 'Contains public sector information licensed under the Open Government Licence v3.0. Source: Glasgow City Council.',
    source_url: TRAFFIC_LISTING, source_date: 'listing updated 2022-04-06; readings are fetched only while they are switched on, including when a link opens with it on',
    limits: [
      'The feed states no unit for its readings.',
      'The feed gives no time zone with its times. They are read as UTC.',
      'One request returns at most 1,000 readings, so it may not cover every detector.',
      'Zero readings are common and can mean no traffic or a faulty detector.',
      'Readings whose detector has no position cannot be drawn or listed. The traffic panel says how many.',
      'Only current readings are shown: the feed gives no history without permission.',
    ],
  },
};
