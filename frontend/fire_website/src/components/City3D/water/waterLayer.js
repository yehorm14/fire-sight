import { over, rising } from '../fade';
import { HYDRANT_SIGN, hydrantImage } from './hydrantSign';

const colors = (nightMode) => (nightMode
  ? { water: '#1f6d99', picked: '#ffd84d', text: '#d6eeff', halo: '#0f0e11', reach: '#9cc9ff', open: '#0f0e11' }
  : { water: '#2f86b5', picked: '#0b4a73', text: '#0b3f61', halo: '#fff', reach: '#0b57b7', open: '#fff' });

/** Zooms and bounds from public/data/water/index.json (a test compares them). */
export const WATER_SOURCE = {
  type: 'vector', tiles: ['/data/water/{z}/{x}/{y}.pbf'], minzoom: 6, maxzoom: 10, bounds: [-7.621, 54.647, -0.752, 60.829],
};
/** The smallest water that has a label, in m², at each zoom: any more would hide the map. */
const LABELLED = ['step', ['zoom'], 1e7, 8, 3e6, 9, 1e6, 10, 3e5, 11, 6e4, 12, 1e4, 14, 0];
const LARGE = 3e6;
const NONE = { type: 'FeatureCollection', features: [] };

/** The map leans back from zoom 12, and only then can a height be seen. */
const RISES = 11.5;
const REACHES_FROM = 11;
const HYDRANTS_FROM = 13;

const format = (value) => ['number-format', value, { locale: 'en-GB', 'max-fraction-digits': 1 }];
/** The same words as volumeLabel and areaLabel in water.js. */
const LABEL = ['case',
  ['has', 'volume'], ['concat', ['case', ['==', ['get', 'how'], 'estimate'], 'about ', ''],
    ['case', ['>=', ['get', 'volume'], 1e6], ['concat', format(['/', ['get', 'volume'], 1e6]), ' million m³'], ['concat', format(['get', 'volume']), ' m³']]],
  ['>=', ['get', 'area'], 1e6], ['concat', format(['/', ['get', 'area'], 1e6]), ' km²'],
  ['concat', format(['/', ['get', 'area'], 1e4]), ' hectares']];

/**
 * `state.water` is null while the layer is off, else { hydrants, reaches, picked }: two addresses or null, and an id or null.
 * A block of water is as tall as the water is deep on average, so it holds as much as the loch.
 */
export const waterLayer = {
  id: 'water',
  sources: ({ water }) => (water ? {
    'open-water': { ...WATER_SOURCE, tiles: WATER_SOURCE.tiles.map((path) => window.location.origin + path) },
    'water-reaches': { type: 'geojson', data: water.reaches ?? NONE },
    hydrants: { type: 'geojson', data: water.hydrants ?? NONE },
  } : {}),
  layers: ({ water, nightMode, hasStreets }) => {
    if (!water) return {};
    const color = colors(nightMode);
    const fill = ['case', ['==', ['id'], water.picked ?? -1], color.picked, color.water];
    const tiles = { source: 'open-water', 'source-layer': 'water' };
    return {
      overStreets: [{ id: 'open-water', type: 'fill', ...tiles, paint: { 'fill-color': fill, 'fill-opacity': 0.75 } }],
      above: [{
        id: 'open-water-depth', type: 'fill-extrusion', ...tiles, minzoom: RISES, filter: ['has', 'depth'],
        paint: {
          'fill-extrusion-color': fill, 'fill-extrusion-opacity': 0.6, 'fill-extrusion-height': rising(RISES, 0, 13, ['get', 'depth']),
        },
      }],
      labels: [
        {
          id: 'water-reaches', type: 'circle', source: 'water-reaches', minzoom: REACHES_FROM,
          paint: {
            'circle-radius': over(REACHES_FROM, 2.5, 15, 6),
            'circle-color': ['case', ['get', 'public'], color.reach, color.open],
            'circle-stroke-color': ['case', ['get', 'public'], color.open, color.reach],
            'circle-stroke-width': 2,
          },
        },
        {
          id: 'hydrants', type: 'symbol', source: 'hydrants', minzoom: HYDRANTS_FROM,
          layout: { 'icon-image': HYDRANT_SIGN, 'icon-size': over(HYDRANTS_FROM, 0.5, 17, 1), 'icon-overlap': 'always' },
        },
        /** MapLibre places the labels of the last layer first, so a large loch keeps its own. */
        ...(hasStreets ? [['open-water-names', '<'], ['open-water-names-large', '>=']].map(([id, compare]) => ({
          id, type: 'symbol', source: 'open-water', 'source-layer': 'names',
          filter: ['all', ['>=', ['get', 'area'], LABELLED], [compare, ['get', 'area'], LARGE]],
          layout: {
            'text-field': ['format', ['get', 'name'], {}, ['case', ['==', ['get', 'name'], ''], '', '\n'], {}, LABEL, { 'font-scale': 0.9 }],
            'text-font': ['Noto Sans Bold'], 'text-size': over(6, 11, 14, 14), 'text-max-width': 9, 'text-padding': 6,
            'symbol-sort-key': ['-', 0, ['get', 'area']],
            /** Without another place to go, a label under a fire station's sign is left out: Loch Ness was. */
            'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.8, 'text-justify': 'auto',
          },
          paint: { 'text-color': color.text, 'text-halo-color': color.halo, 'text-halo-width': 1.6 },
        })) : []),
      ],
    };
  },
  imageIds: [HYDRANT_SIGN],
  missingImage: hydrantImage,
  pickable: { hydrants: 'hydrant', 'open-water': 'water', 'open-water-depth': 'water', 'open-water-names': 'water', 'open-water-names-large': 'water' },
};
