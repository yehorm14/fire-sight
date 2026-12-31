import { over } from '../fade';
import { KINDS } from './essentials';
import { ESSENTIAL_SIGNS, essentialImage } from './essentialSigns';

/** From further out there are too many to tell apart. */
const FROM = 12;
const NAMES_FROM = 14.5;
const UNNAMED_BLOCK = KINDS.find(({ id }) => id === 'flats').label;

/** `state.essentials` is the address of the places, or null while they are off or not loaded. */
export const essentialsLayer = {
  id: 'essentials',
  sources: ({ essentials }) => (essentials ? { essentials: { type: 'geojson', data: essentials } } : {}),
  layers: ({ essentials, nightMode, hasStreets }) => {
    if (!essentials) return {};
    return {
      labels: [{
        id: 'essentials', type: 'symbol', source: 'essentials', minzoom: FROM,
        layout: {
          'icon-image': ['concat', 'essential-', ['get', 'kind']],
          'icon-size': over(FROM, 0.5, 15, 0.74, 17, 0.95),
          'icon-overlap': ['step', ['zoom'], 'never', 15.5, 'always'],
          'icon-padding': 5,
          'symbol-sort-key': ['match', ['get', 'kind'], 'ambulance', 0, 'battery', 1, 'care', 2, 'fuel', 3, 'flats', 5, 4],
          ...(hasStreets ? {
            'text-field': ['step', ['zoom'], '', NAMES_FROM, ['case', ['==', ['get', 'name'], UNNAMED_BLOCK], '', ['get', 'name']]], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5,
            'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-max-width': 9, 'text-optional': true,
          } : {}),
        },
        paint: {
          'icon-opacity': over(FROM, 0, FROM + 0.5, 1),
          ...(hasStreets ? { 'text-color': nightMode ? '#f7f4f4' : '#2a2022', 'text-halo-color': nightMode ? '#0f0e11' : '#fff', 'text-halo-width': 1.6 } : {}),
        },
      }],
    };
  },
  imageIds: ESSENTIAL_SIGNS,
  missingImage: essentialImage,
  pickable: { essentials: 'essential' },
};
