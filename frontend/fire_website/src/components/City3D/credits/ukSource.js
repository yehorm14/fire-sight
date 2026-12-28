const OGL = 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/';

/** The sources of the UK risk scores, from docs/UK_RISK.md. The release has no record file of its own for the page. */
export const UK_SOURCE = {
  id: 'uk_risk', title: 'Method, limits and every source on GitHub', publisher: 'Fire Sight',
  licence: 'Open Government Licence v3.0', licence_url: OGL,
  licences: [
    { for: 'Fires, deprivation, census, property, food hygiene and outlines', name: 'Open Government Licence v3.0', url: OGL },
    { for: 'UK composite deprivation index by mySociety', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  ],
  attribution: 'Calculated by Fire Sight from data of the Ministry of Housing, Communities and Local Government, the Scottish Fire and Rescue Service, '
    + 'the Scottish Government, NISRA, the Office for National Statistics, the Valuation Office Agency, the Food Standards Agency and mySociety. '
    + 'Contains public sector information licensed under the Open Government Licence v3.0. '
    + 'Contains OS data © Crown copyright and database right 2026.',
  source_url: 'https://github.com/yehorm14/fire-sight/blob/main/docs/UK_RISK.md', source_date: 'release 2026-27.1, made on 2026-12-28',
  limits: [
    'A score is a rank within one nation. Two nations cannot be compared by it.',
    'It says nothing about a household or a single building.',
    'Wales and Northern Ireland publish no fires by small area, so their scores are learned from England\'s fires.',
    'Council outlines are simplified, and islands smaller than 1 km² are left out of them.',
    'The scores need the map, which needs WebGL 2.',
  ],
};
