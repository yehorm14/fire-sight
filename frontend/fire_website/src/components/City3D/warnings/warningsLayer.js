import { LEVELS, areaUrl } from './warnings';

const byLevel = (value) => ['match', ['get', 'level'], ...LEVELS.slice(0, -1).flatMap((item) => [item.level, item[value]]), LEVELS.at(-1)[value]];
const EDGE = '#10295e';

/** `state.warnings` is null while they are off or not loaded, else { url, picked }: the picked one's whole area is drawn too. */
export const warningsLayer = {
  id: 'warnings',
  sources: ({ warnings }) => (warnings ? {
    warnings: { type: 'geojson', data: warnings.url },
    ...(warnings.picked ? { 'warning-area': { type: 'geojson', data: areaUrl(warnings.picked) } } : {}),
  } : {}),
  layers: ({ warnings }) => (warnings ? {
    ...(warnings.picked ? {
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
