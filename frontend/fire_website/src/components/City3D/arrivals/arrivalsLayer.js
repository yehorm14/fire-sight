import { over } from '../fade';
import { BANDS } from './arrivals';

/**
 * From soonest to latest: two greens for within 8 minutes, amber and brown for later, so that no two neighbours look
 * alike on a thin line. Every pair was checked for colour blindness. No red, which means fires, and no violet, which means traffic.
 */
const COLORS = { day: ['#005f56', '#1fa192', '#dd7c00', '#7a2b00'], night: ['#7df5d6', '#17858a', '#ffbe3d', '#c24a12'] };
const TEXT = { day: { color: '#2a2022', halo: '#fff' }, night: { color: '#f7f4f4', halo: '#0f0e11' } };
/** From here on a street has room for its band in words. */
const WORDS_ZOOM = 14;
export const reachColors = (nightMode) => COLORS[nightMode ? 'night' : 'day'];
const WIDTH = [10, 1.2, 12, 2, 14, 5, 17, 16];

/** `state.reach` is of useArrivals.js, or null while it is off or has not loaded. */
export const arrivalsLayer = {
  id: 'reach',
  sources: ({ reach }) => (reach ? { reach: { type: 'geojson', data: reach.shapes, tolerance: 0.5 } } : {}),
  layers: ({ reach, nightMode, hasStreets }) => {
    if (!reach) return {};
    const banded = ([first, ...rest]) => ['step', ['get', 'drive'], first, ...rest.flatMap((value, i) => [reach.limits[i], value])];
    const text = TEXT[nightMode ? 'night' : 'day'];
    return {
      overStreets: [{
        id: 'reach', type: 'line', source: 'reach', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': banded(reachColors(nightMode)),
          'line-width': over(...WIDTH),
        },
      }],
      labels: hasStreets ? [{
        id: 'reach-minutes', type: 'symbol', source: 'reach', minzoom: WORDS_ZOOM,
        layout: {
          'symbol-placement': 'line-center', 'text-field': banded(BANDS.map((band) => `${band.replace(' or more', '+')} min`)),
          'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-padding': 70,
        },
        paint: { 'text-color': text.color, 'text-halo-color': text.halo, 'text-halo-width': 2 },
      }] : [],
    };
  },
  pickable: { reach: 'street' },
};
