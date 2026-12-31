import { FORECAST_BANDS } from '../../../forecastBands';
import { GROUND_UNDER_MOVING, MOVING_FROM, MOVING_FULLY, fadeTo, isMoving, over } from '../fade';
import { wardFill } from './wardAppearance';

const colors = (nightMode) => (nightMode
  ? { line: '#d3cccd', selected: '#ffd84d', text: '#f7f4f4', halo: '#0f0e11' }
  : { line: '#5a3a3e', selected: '#1f1a1b', text: '#2a2022', halo: '#fff' });

const countBands = FORECAST_BANDS.filter(({ min }) => min !== undefined).sort((a, b) => a.min - b.min);

// The site's financial year label, such as "FY 2026/27".
export const yearLabel = ({ year }) => `FY ${year.slice(0, 5)}${year.slice(-2)}`;
export const yearProperty = ({ year }) => 'y' + year.slice(0, 4);

export function wardColorExpression(year, nightMode, format = (color) => color) {
  const [first, ...rest] = countBands.map((band) => [band.min, format(wardFill(band, nightMode))]);
  return ['step', ['get', yearProperty(year)], first[1], ...rest.flat()];
}

export const wardLabelExpression = (year) => ['concat', ['get', 'ward_name'], '\n', ['to-string', ['get', yearProperty(year)]],
  ...(year.forecast ? [' forecast'] : [])];

const BETWEEN_STRIPES = 0.6;
const stripeId = (color) => 'stripe-' + color;

// Forecast years use a striped fill, so they never look like recorded counts.
export function stripeImage(color) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  // The band's own colour, paler, between the stripes: against bare ground they were louder than anything on the streets.
  context.fillStyle = color;
  context.globalAlpha = BETWEEN_STRIPES;
  context.fillRect(0, 0, size, size);
  context.globalAlpha = 1;
  context.strokeStyle = color;
  context.lineWidth = 9;
  for (const offset of [-size, 0, size]) {
    context.beginPath();
    context.moveTo(offset - 8, size + 8);
    context.lineTo(offset + size + 8, -8);
    context.stroke();
  }
  return context.getImageData(0, 0, size, size);
}

function ringCentre(ring) {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let i = 1; i < ring.length; i += 1) {
    const cross = ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
    area += cross;
    x += (ring[i - 1][0] + ring[i][0]) * cross;
    y += (ring[i - 1][1] + ring[i][1]) * cross;
  }
  return { area: Math.abs(area), point: [x / (3 * area), y / (3 * area)] };
}

const labelCache = new WeakMap();

export function wardLabelPoints(wards) {
  if (!labelCache.has(wards)) {
    labelCache.set(wards, {
      type: 'FeatureCollection',
      features: wards.features.map(({ properties, geometry }) => {
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        const largest = polygons.map(([outer]) => ringCentre(outer)).sort((a, b) => b.area - a.area)[0];
        return { type: 'Feature', properties, geometry: { type: 'Point', coordinates: largest.point } };
      }),
    });
  }
  return labelCache.get(wards);
}

// Lighter near the ground, most of all at night, so that the blocks stand out from every ward colour.
const wardOpacity = (far, near, most) => over(MOVING_FROM, far, MOVING_FULLY, Math.min(far, most), 13, Math.min(far, most), 16, Math.min(near, most));

export const firesLayer = {
  id: 'fires',
  sources: ({ wards }) => ({
    wards: { type: 'geojson', data: wards },
    'ward-labels': { type: 'geojson', data: wardLabelPoints(wards) },
  }),
  layers: ({ year, wardId, nightMode, hasStreets, uk, hills, reach, moving }) => {
    /** Away from Glasgow the wards stay in the style unseen, so that they fade out, and back in. */
    const here = !uk?.shown;
    /** The streets carry the colours, and the wards would drown them. */
    const filled = here && !reach;
    const color = colors(nightMode);
    const most = isMoving({ moving }) ? GROUND_UNDER_MOVING : 1;
    // Both fills stay in the style: a hidden layer has no tiles built, and showing it would leave the wards
    // bare until they were.
    const fill = (shown, opacity) => fadeTo('fill', filled && shown && opacity, hills);
    const line = (opacity) => fadeTo('line', here && opacity, hills);
    return {
      ground: [
        {
          id: 'ward-observed', type: 'fill', source: 'wards',
          paint: { 'fill-color': wardColorExpression(year, nightMode), ...fill(!year.forecast, wardOpacity(0.85, nightMode ? 0.45 : 0.75, most)) },
        },
        {
          id: 'ward-forecast', type: 'fill', source: 'wards',
          paint: { 'fill-pattern': wardColorExpression(year, nightMode, stripeId), ...fill(year.forecast, wardOpacity(0.9, nightMode ? 0.6 : 0.8, most)) },
        },
      ],
      overStreets: [
        { id: 'ward-line', type: 'line', source: 'wards', paint: { 'line-color': color.line, 'line-width': 1.2, ...line(0.7) } },
        // A light edge either side by day, dark at night, so that the line also shows against the darkest reds.
        {
          id: 'ward-selected-edge', type: 'line', source: 'wards', filter: ['==', ['get', 'ward_id'], wardId],
          layout: { 'line-join': 'round' }, paint: { 'line-color': color.halo, 'line-width': 8, ...line(filled && 1) },
        },
        {
          id: 'ward-selected', type: 'line', source: 'wards', filter: ['==', ['get', 'ward_id'], wardId],
          layout: { 'line-join': 'round' }, paint: { 'line-color': color.selected, 'line-width': 4, ...line(filled && 1) },
        },
      ],
      labels: hasStreets && filled ? [{
        id: 'ward-names', type: 'symbol', source: 'ward-labels', maxzoom: 13.5,
        layout: { 'text-field': wardLabelExpression(year), 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-max-width': 8 },
        paint: { 'text-color': color.text, 'text-halo-color': color.halo, 'text-halo-width': 1.6 },
      }] : [],
    };
  },
  // Added before the tiles ask for them, so that the wards never wait for the street style's own images.
  imageIds: [...new Set([false, true].flatMap((nightMode) => countBands.map((band) => stripeId(wardFill(band, nightMode)))))],
  missingImage: (id) => (id.startsWith('stripe-') ? stripeImage(id.slice(7)) : null),
  pickable: { 'ward-observed': 'ward', 'ward-forecast': 'ward' },
};
