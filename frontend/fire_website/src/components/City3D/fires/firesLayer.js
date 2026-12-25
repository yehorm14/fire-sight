import { FORECAST_BANDS } from '../../../forecastBands';
import { wardFill } from '../../Map/wardAppearance';
import { shortPeriodLabel } from '../../../wardProjection';

const colors = (nightMode) => (nightMode
  ? { line: '#cbd5e1', selected: '#fef08a', text: '#f2f6fc', halo: '#0c1017' }
  : { line: '#3e5147', selected: '#1d3428', text: '#26352c', halo: '#fcfdf9' });

const countBands = FORECAST_BANDS.filter(({ min }) => min !== undefined).sort((a, b) => a.min - b.min);

// The site's financial year label, such as "FY 2026/27".
export const yearLabel = ({ year }) => shortPeriodLabel({ years: [year] });
export const yearProperty = ({ year }) => 'y' + year.slice(0, 4);

export function wardColorExpression(year, nightMode, format = (color) => color) {
  const [first, ...rest] = countBands.map((band) => [band.min, format(wardFill(band, nightMode))]);
  return ['step', ['get', yearProperty(year)], first[1], ...rest.flat()];
}

export const wardLabelExpression = (year) => ['concat', ['get', 'ward_name'], '\n', ['to-string', ['get', yearProperty(year)]],
  ...(year.forecast ? [' forecast'] : [])];

const stripeId = (color) => 'stripe-' + color;

// Forecast years use a striped fill, so they never look like recorded counts.
export function stripeImage(color) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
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

// Lighter near the ground, where a strong blue between buildings would read as water.
const wardOpacity = (far, near) => ['interpolate', ['linear'], ['zoom'], 13, far, 16, near];

export const firesLayer = {
  id: 'fires',
  sources: ({ wards }) => ({
    wards: { type: 'geojson', data: wards },
    'ward-labels': { type: 'geojson', data: wardLabelPoints(wards) },
  }),
  layers: ({ year, wardId, nightMode, hasStreets }) => {
    const color = colors(nightMode);
    // Both fills stay in the style: a hidden layer has no tiles built, and showing it would leave the wards
    // bare until they were.
    const fill = (shown, opacity) => ({ 'fill-opacity': shown ? opacity : 0, 'fill-opacity-transition': { duration: 0 } });
    return {
      ground: [
        {
          id: 'ward-observed', type: 'fill', source: 'wards',
          paint: { 'fill-color': wardColorExpression(year, nightMode), ...fill(!year.forecast, wardOpacity(0.5, 0.3)) },
        },
        {
          id: 'ward-forecast', type: 'fill', source: 'wards',
          paint: { 'fill-pattern': wardColorExpression(year, nightMode, stripeId), ...fill(year.forecast, wardOpacity(0.6, 0.45)) },
        },
      ],
      overStreets: [
        { id: 'ward-line', type: 'line', source: 'wards', paint: { 'line-color': color.line, 'line-width': 1.2, 'line-opacity': 0.7 } },
        {
          id: 'ward-selected', type: 'line', source: 'wards', filter: ['==', ['get', 'ward_id'], wardId],
          layout: { 'line-join': 'round' }, paint: { 'line-color': color.selected, 'line-width': 4 },
        },
      ],
      labels: hasStreets ? [{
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
