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
