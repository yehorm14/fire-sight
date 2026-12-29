import { over } from '../fade';

/** Blue as on the lights of an engine. Not red: on this map red means fires. */
const COLORS = { day: { line: '#1f5fe0', edge: '#ffffff' }, night: { line: '#7fb2ff', edge: '#10192e' } };
const WIDTH = [9, 2.5, 12, 4, 15, 7, 18, 16];
const wider = (by) => WIDTH.map((value, i) => (i % 2 ? value + by : value));
const ROUND = { 'line-cap': 'round', 'line-join': 'round' };

/** The second engine's way is dashed, so that both show where they share a street. `state.engines` is of useEngines.js, or null. The engines themselves are drawn by enginesOnMap.js. */
export const enginesLayer = {
  id: 'engines',
  sources: ({ engines }) => (engines?.routes ? { engines: { type: 'geojson', data: engines.routes, tolerance: 0.2 } } : {}),
  layers: ({ engines, nightMode }) => {
    if (!engines?.routes) return {};
    const { line, edge } = COLORS[nightMode ? 'night' : 'day'];
    return {
      overStreets: [
        { id: 'engines-edge', type: 'line', source: 'engines', layout: ROUND, paint: { 'line-color': edge, 'line-width': over(...wider(4)), 'line-opacity': 0.9 } },
        { id: 'engines', type: 'line', source: 'engines', layout: ROUND, paint: { 'line-color': line, 'line-width': over(...WIDTH) } },
        {
          id: 'engines-second', type: 'line', source: 'engines', filter: ['==', ['get', 'order'], 'second'], layout: { 'line-join': 'round' },
          paint: { 'line-color': edge, 'line-width': over(...wider(-1.8)), 'line-dasharray': [1.2, 1.6] },
        },
      ],
    };
  },
  pickable: {},
};
