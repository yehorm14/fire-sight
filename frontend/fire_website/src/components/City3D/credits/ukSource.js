const OGL = 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/';

/** The sources of the UK risk scores, from docs/UK_RISK.md. The release has no record file of its own for the page. */
export const UK_SOURCE = {
  id: 'uk_risk', title: 'Method, limits and every source on GitHub', publisher: 'Fire Sight',
  licence: 'Open Government Licence v3.0', licence_url: OGL,
  licences: [
    { for: 'Fires, deprivation, census, property, food hygiene and outlines', name: 'Open Government Licence v3.0', url: OGL },
    { for: 'UK composite deprivation index by mySociety', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    { for: 'Shops from Overture Maps', name: 'CDLA Permissive 2.0', url: 'https://cdla.dev/permissive-2-0/' },
  ],
  attribution: 'Calculated by Fire Sight from data of the Ministry of Housing, Communities and Local Government, the Scottish Fire and Rescue Service, '
    + 'the Scottish Government, NISRA, the Office for National Statistics, the Valuation Office Agency, the Food Standards Agency and mySociety. '
    + 'Contains public sector information licensed under the Open Government Licence v3.0. '
    + 'Contains OS data © Crown copyright and database right 2026.',
  source_url: 'https://github.com/yehorm14/fire-sight/blob/main/docs/UK_RISK.md', source_date: 'release 2026-27.1, made on 2026-12-28',
  limits: [
    'A score is a rank within one nation. Two nations cannot be compared by it.',
    'It says nothing about a household or a single building.',
    'Shop points are the reader\'s own and not part of the model. The shops are those on an open map, so some are missing.',
    'Wales and Northern Ireland publish no fires by small area, so their scores are learned from England\'s fires.',
    'Council outlines are simplified, and islands smaller than 1 km² are left out of them.',
    'The scores need the map, which needs WebGL 2.',
  ],
};

/** The levels for single buildings in London, from the manifest of their release. */
export const LONDON_SOURCE = {
  id: 'london_buildings', title: 'How the levels are made and tested, on GitHub', publisher: 'Fire Sight',
  licence: 'Open Database License 1.0', licence_url: 'https://opendatacommons.org/licenses/odbl/1-0/',
  licences: [
    { for: 'Building outlines', name: 'Open Database License 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
    { for: 'Fires of the London Fire Brigade', name: 'Open Government Licence v3.0', url: OGL },
  ],
  attribution: 'Contains London Fire Brigade data under the Open Government Licence. Building outlines from Overture Maps Foundation, '
    + '© OpenStreetMap contributors and others.',
  source_url: 'https://github.com/yehorm14/fire-sight/blob/main/docs/UK_RISK.md#single-buildings-in-london',
  source_date: 'release 2026-27.1, made on 2026-12-28',
  limits: [
    'Homes are left out: London publishes their fires to about 50 m only.',
    'A level is about buildings like the one shown, and does not say that it will burn or that anyone is at fault.',
    'Heights are rough and must not be used to say that a building is a high-rise.',
    'In a trial in Washington DC, lists of the riskiest buildings did not lead inspectors to more violations than usual.',
  ],
};

/** The flood zones are drawn by the three agencies' own services (flood/zones.js), so their date is that of the day. */
export const ZONES_SOURCE = {
  id: 'flood_zones', title: 'Flood Map for Planning, and SEPA Flood Maps', publisher: 'Environment Agency, Natural Resources Wales and SEPA',
  licence: 'Open Government Licence v3.0', licence_url: OGL,
  attribution: '© Environment Agency copyright and/or database right 2025. All rights reserved. '
    + 'Contains Natural Resources Wales information © Natural Resources Wales and database right. All rights reserved. '
    + 'Some features of this information are based on digital spatial data licensed from the UK Centre for Ecology & Hydrology © UKCEH. '
    + 'Defra, Met Office and DARD Rivers Agency © Crown copyright. © Cranfield University. © James Hutton Institute. '
    + '© SEPA 2025; this SEPA product is licensed under the Open Government Licence version 3.0. '
    + 'Contains OS data © Crown copyright and database right.',
  source_url: 'https://environment.data.gov.uk/dataset/04532375-a198-476e-985e-0579a0a11b47', source_date: 'live, as the agencies show it',
  documents: [{ name: 'Wales', url: 'https://datamap.gov.wales/layers/inspire-nrw:NRW_FLOODZONE_RIVERS_SEAS_MERGED' }, { name: 'Scotland', url: 'https://map.sepa.org.uk/server/rest/services/Open/Flood_Maps/MapServer' }],
  limits: [
    'Made for planning. It gives an indication for an area of land and is not suitable for showing whether an individual property is at risk.',
    'Rivers and the sea only: flooding from heavy rain, sewers and groundwater is not shown.',
    'England\'s zones are for the present day and leave flood defences out. Those of Wales allow for climate change. Scotland\'s map starts at 1 in 200 a year for rivers too. So the three cannot be compared.',
    'The pictures come from the agencies\' services while you look, so nothing shows when those are down.',
  ],
};

/** Read live while they are on (warnings/useWarnings.js). */
export const WARNINGS_SOURCE = {
  id: 'flood_warnings', title: 'Real-time flood monitoring service', publisher: 'Environment Agency',
  licence: 'Open Government Licence v3.0', licence_url: OGL,
  attribution: 'This uses Environment Agency flood and river level data from the real-time data API (Beta).',
  source_url: 'https://environment.data.gov.uk/flood-monitoring/doc/reference', source_date: 'live, asked for again every 15 minutes',
  limits: [
    'England only. Wales, Scotland and Northern Ireland have services of their own.',
    'It can be some minutes behind, so check GOV.UK before you act on it.',
    'A circle stands in the middle of the area warned, which can be many kilometres long.',
  ],
};

/** The file is made by data-pipeline/burnt_ground/build.py. */
export const BURNT_SOURCE = {
  id: 'burnt_ground', title: 'Scottish wildfire and muirburn extents', publisher: 'NatureScot',
  licence: 'Open Government Licence v3.0', licence_url: OGL,
  attribution: '© NatureScot, licensed under the Open Government Licence. © European Union, 2000-2018, European Forest Fire Information System',
  source_url: 'https://gis-downloads.nature.scot/WILDFIRE_SCOTLAND_GEOJSON_4326.zip', source_date: 'from 2018 on, revised 2026-10-14',
  limits: [
    'Not complete: clouds hide the ground from satellites, and NatureScot\'s staff cannot map every fire.',
    'Burnt ground under 5 hectares is left out, and the outlines are simplified.',
    'Only those that a person mapped are known to be wildfires. The others may be planned burning of heather.',
    'The same ground can have burnt more than once, so the areas must not be added up.',
  ],
};
