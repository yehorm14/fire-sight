import { over } from '../fade';
import { SIGN_IDS, signImage } from './signs';

const text = (nightMode) => (nightMode ? { color: '#f7f4f4', halo: '#0f0e11' } : { color: '#2a2022', halo: '#fff' });
// From further out they would hide the councils' colours.
const FROM = 8.8;
const NAMES_FROM = 12.5;

/** `state.sites` is the address of the signs, or null while they are off or not loaded. */
export const sitesLayer = {
  id: 'signs',
  sources: ({ sites }) => (sites ? { signs: { type: 'geojson', data: sites } } : {}),
  layers: ({ sites, nightMode, hasStreets }) => {
    if (!sites) return {};
    const { color, halo } = text(nightMode);
    return {
      labels: [{
        id: 'signs', type: 'symbol', source: 'signs', minzoom: FROM,
        layout: {
          'icon-image': ['concat', 'sign-', ['get', 'kind']],
          'icon-size': over(FROM, 0.4, 11, 0.58, 14, 0.9, 17, 1.1),
          // From close by every one shows, also where two stand together. Fire stations go first.
          'icon-overlap': ['step', ['zoom'], 'never', 11, 'always'],
          'icon-padding': 1,
          'symbol-sort-key': ['match', ['get', 'kind'], 'fire', 0, 'hospital', 1, 2],
          ...(hasStreets ? {
            'text-field': ['step', ['zoom'], '', NAMES_FROM, ['get', 'name']], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
            'text-anchor': 'top', 'text-offset': [0, 1.3], 'text-max-width': 9, 'text-optional': true,
          } : {}),
        },
        paint: {
          'icon-opacity': over(FROM, 0, FROM + 0.5, 1),
          ...(hasStreets ? { 'text-color': color, 'text-halo-color': halo, 'text-halo-width': 1.6 } : {}),
        },
      }],
    };
  },
  imageIds: SIGN_IDS,
  missingImage: signImage,
  pickable: { signs: 'site' },
};
