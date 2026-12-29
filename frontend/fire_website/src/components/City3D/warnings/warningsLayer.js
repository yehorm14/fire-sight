import { LEVELS } from './warnings';

const byLevel = (value) => ['match', ['get', 'level'], ...LEVELS.slice(0, -1).flatMap((item) => [item.level, item[value]]), LEVELS.at(-1)[value]];
const EDGE = '#10295e';

/** `state.warnings` is null while they are off or not loaded, else { url, area }: `area` is the outline of the picked one, or null. */
export const warningsLayer = {
  id: 'warnings',
  sources: ({ warnings }) => (warnings ? {
    warnings: { type: 'geojson', data: warnings.url },
    ...(warnings.area ? { 'warning-area': { type: 'geojson', data: warnings.area } } : {}),
  } : {}),
  layers: ({ warnings }) => (warnings ? {
    ...(warnings.area ? {
      overStreets: [
        { id: 'warning-area', type: 'fill', source: 'warning-area', paint: { 'fill-color': '#2f7de1', 'fill-opacity': 0.5 } },
        { id: 'warning-area-line', type: 'line', source: 'warning-area', paint: { 'line-color': EDGE, 'line-width': 2 } },
      ],
    } : {}),
    labels: [{
      id: 'warnings', type: 'circle', source: 'warnings', layout: { 'circle-sort-key': ['-', ['get', 'level']] },
      paint: { 'circle-radius': byLevel('radius'), 'circle-color': byLevel('color'), 'circle-stroke-color': EDGE, 'circle-stroke-width': 3 },
    }],
  } : {}),
  pickable: { warnings: 'warning' },
};
