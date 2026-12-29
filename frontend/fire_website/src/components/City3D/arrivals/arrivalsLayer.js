import { over } from '../fade';

/** From soonest to latest, one hue, checked for colour blindness against the ground of each mode. */
const COLORS = { day: ['#57aba4', '#2f858b', '#165c68', '#0a323b'], night: ['#2e7a80', '#4ba5a5', '#82cdc4', '#d6f5ea'] };
export const reachColors = (nightMode) => COLORS[nightMode ? 'night' : 'day'];
const WIDTH = [10, 1.2, 12, 2, 14, 5, 17, 16];

/** `state.reach` is of useArrivals.js, or null while it is off or has not loaded. */
export const arrivalsLayer = {
  id: 'reach',
  sources: ({ reach }) => (reach ? { reach: { type: 'geojson', data: reach.shapes, tolerance: 0.5 } } : {}),
  layers: ({ reach, nightMode }) => {
    if (!reach) return {};
    const [first, ...rest] = reachColors(nightMode);
    return {
      overStreets: [{
        id: 'reach', type: 'line', source: 'reach', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['step', ['get', 'drive'], first, ...rest.flatMap((color, i) => [reach.limits[i], color])],
          'line-width': over(...WIDTH),
        },
      }],
    };
  },
  pickable: { reach: 'street' },
};
