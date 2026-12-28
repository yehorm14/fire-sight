import { rising } from '../fade';
import { widened } from '../shape';

/** The street map's tiles hold many buildings as one shape, so a picked one is drawn again, a little larger. */
const SKIN_M = 0.4;
const COLORS = { day: '#2a2022', night: '#ffd84d' };

/** `state.building` is { part, height, base } of the picked building outside Glasgow, or null. */
export const buildingLayer = {
  id: 'building',
  sources: ({ building }) => (building
    ? { 'building-picked': { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: widened(building.part, SKIN_M) } } } : {}),
  layers: ({ building, nightMode }) => ({
    above: building ? [{
      id: 'building-picked', type: 'fill-extrusion', source: 'building-picked', minzoom: 14,
      paint: {
        'fill-extrusion-height': rising(14, 0, 15, building.height + SKIN_M),
        'fill-extrusion-base': rising(14, 0, 15, building.base),
        'fill-extrusion-color': COLORS[nightMode ? 'night' : 'day'],
      },
    }] : [],
  }),
  pickable: {},
};
