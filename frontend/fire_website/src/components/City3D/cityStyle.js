import { startTimeLimit } from '../../startTimeLimit';
import { readJsonWithin } from '../../useApiResource';
import { CITY_LAYERS } from './cityLayers';
import { over, rising } from './fade';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const STYLE_TIMEOUT_MS = 10_000;
// Liberty is far smaller than this. Past it the body is dropped unread.
const STYLE_MOST_BYTES = 2_000_000;

const DAY = {
  ground: '#f3f1f0', park: '#d5e3cd', water: '#8fb8cf', road: '#fff', casing: '#cdc6c5', rail: '#aaa3a3',
  // Pale blocks, so that the ward colours between them carry the picture.
  text: '#2a2022', halo: '#fff', low: '#fbfcff', tall: '#bcc2cf', estimated: '#a9a6ab',
  picked: '#2a2022', flooded: '#4a8ce0', sky: '#cfdde6', horizon: '#f5f3f2',
  // Lit slopes only half as strong as shaded ones: full white washed the ward colours out.
  shade: '#2a1c1e', lit: 'rgba(255, 255, 255, 0.55)', contour: '#ffffff',
};
const NIGHT = {
  ground: '#1b1a1f', park: '#22332b', water: '#123a52', road: '#55505a', casing: '#121115', rail: '#625c67',
  // Night blocks are lighter than every shaded ward, so that their outlines can be made out.
  text: '#f7f4f4', halo: '#0f0e11', low: '#cfccd2', tall: '#f3efec', estimated: '#a19ca6',
  picked: '#ffd84d', flooded: '#9cc9ff', sky: '#0f0e13', horizon: '#2e2a33',
  shade: '#000000', lit: 'rgba(170, 162, 175, 0.5)', contour: '#e9e2e3',
};

export const cityColors = (nightMode) => (nightMode ? NIGHT : DAY);

// The same values as public/data/city3d/terrain.json (a test compares them). terrain.py rounds the
// bounds inwards, so no tile outside the built set is requested.
export const TERRAIN_SOURCE = {
  type: 'raster-dem',
  tiles: ['/data/city3d/terrain/{z}/{x}/{y}.png'],
  tileSize: 512,
  encoding: 'terrarium',
  minzoom: 8,
  maxzoom: 12,
  bounds: [-4.4824, 55.72715, -4.043, 55.97375],
};
export const TERRAIN = { source: 'terrain', exaggeration: 1 };

// Zooms and bounds from public/data/city3d/buildings-index.json (a test compares them).
export const BUILDINGS_SOURCE = {
  type: 'vector',
  tiles: ['/data/city3d/buildings/{z}/{x}/{y}.pbf'],
  minzoom: 13,
  maxzoom: 14,
  bounds: [-4.39242, 55.78127, -4.07171, 55.92964],
  promoteId: 'uid',
};
// The footprints that cross a z14 tile edge, whole, in coarser tiles: MapLibre draws a feature only while
// its own tile is in view. buildings.py puts each block in one of these sources, never two.
export const WIDE_BUILDINGS_SOURCES = {
  'buildings-wide': { ...BUILDINGS_SOURCE, minzoom: 12, maxzoom: 12 },
  'buildings-widest': { ...BUILDINGS_SOURCE, minzoom: 11, maxzoom: 11 },
};
// Each building source has one layer of the same name.
export const BUILDING_LAYERS = ['buildings', ...Object.keys(WIDE_BUILDINGS_SOURCES)];

// Height lines every 10 m inside the wards, from contours.py. One small file, so it needs no tiles.
export const CONTOURS_PATH = '/data/city3d/contours.geojson';

// Tiles are fetched in MapLibre's worker, so their addresses are made absolute.
const absolute = (source) => ({ ...source, tiles: source.tiles.map((path) => window.location.origin + path) });

const DROPPED_SOURCE_LAYERS = new Set(['building', 'poi', 'boundary', 'aerodrome_label', 'landuse', 'aeroway']);
const DROPPED_LAYERS = /shield|one_way|natural_earth|hatching|area_pattern|label_(country|state)/;
/** In Glasgow the wards' names stand in their place. */
const CITY_LABEL = /label_city/;
const TOWN_LABEL = /label_(city|town)/;
/** With open water on, waterLayer.js names the lochs itself: the street map keeps the names of bays and firths. */
const withoutLochNames = (layer) => (layer['source-layer'] === 'water_name'
  ? { ...layer, filter: ['all', layer.filter ?? true, ['!=', ['get', 'class'], 'lake']] } : layer);
/** From high up the roads of a whole county would hide its small areas. */
const FAINT_FROM_AFAR = over(7, 0.15, 10, 0.4, 13, 1);

// Quiet street map: neutral ground and one road colour, so ward colours carry the data.
function basemapLayer(layer, colors) {
  // The style is a third party's. Only the background and layers of the street source are taken from it.
  if (typeof layer?.id !== 'string' || (layer.type !== 'background' && layer.source !== 'openmaptiles')) return null;
  const sourceLayer = layer['source-layer'];
  if (DROPPED_SOURCE_LAYERS.has(sourceLayer) || DROPPED_LAYERS.test(layer.id)) return null;
  const paint = { ...layer.paint };
  if (layer.type === 'background') return { ...layer, paint: { 'background-color': colors.ground } };
  if (layer.type === 'symbol') {
    return {
      ...layer,
      // Leaves out burns that run underground through the centre.
      ...(sourceLayer === 'waterway' ? { filter: ['==', ['get', 'class'], 'river'] } : {}),
      paint: { ...paint, 'text-color': colors.text, 'text-halo-color': colors.halo, 'text-halo-width': 1.4 },
    };
  }
  if (layer.type === 'line') {
    paint['line-color'] = sourceLayer === 'waterway' ? colors.water
      : sourceLayer === 'park' ? colors.park
        : layer.id.includes('casing') ? colors.casing
          : layer.id.includes('rail') ? colors.rail : colors.road;
    return { ...layer, paint };
  }
  if (layer.type === 'fill') {
    return {
      ...layer,
      paint: sourceLayer === 'water' ? { 'fill-color': colors.water } : { 'fill-color': colors.park, 'fill-opacity': 0.6 },
    };
  }
  return null;
}

export async function loadBasemap(signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const stopTimeLimit = startTimeLimit(STYLE_TIMEOUT_MS, abort);
  try {
    const response = await fetch(STYLE_URL, { signal: controller.signal });
    if (!response.ok) throw new Error('Street map style could not load.');
    const style = await readJsonWithin(response, STYLE_MOST_BYTES);
    // MapLibre refuses a whole style for one fault, so a wrong shape must not reach it with our layers.
    // A source without a type or an address passes MapLibre's validation and then breaks the diff.
    const streets = style?.sources?.openmaptiles;
    const addressed = typeof streets?.url === 'string'
      || (Array.isArray(streets?.tiles) && streets.tiles.length > 0 && streets.tiles.every((tile) => typeof tile === 'string'));
    if (!Array.isArray(style?.layers) || typeof style.glyphs !== 'string' || streets?.type !== 'vector' || !addressed) {
      throw new Error('Street map style is not as expected.');
    }
    return style;
  } finally {
    stopTimeLimit();
    signal?.removeEventListener('abort', abort);
  }
}

// Relief from the terrain source, with the ground itself still at exaggeration 1. It is lit from the
// north-west on the map, not the screen, so a hill keeps its shadow when the view turns. MapLibre
// warns that a source of its own would shade more finely, but that downloads a second set of tiles
// (about 0.45 MB more before the first view). It fades out towards street level (zoom 15 and in), where
// one hill fills the screen and shading it only slows drawing, most of all without a graphics card.
const RELIEF_FADE_ZOOM = 13.5;
const RELIEF_END_ZOOM = 15;
const hillshadeLayer = (colors) => ({
  id: 'relief', type: 'hillshade', source: 'terrain', minzoom: TERRAIN_SOURCE.minzoom, maxzoom: RELIEF_END_ZOOM,
  paint: {
    'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], RELIEF_FADE_ZOOM, 0.85, RELIEF_END_ZOOM, 0],
    'hillshade-illumination-anchor': 'map',
    'hillshade-illumination-direction': 315,
    'hillshade-shadow-color': colors.shade,
    'hillshade-highlight-color': colors.lit,
    'hillshade-accent-color': colors.shade,
  },
});

// The shading alone says which way the ground slopes, not how high it is, and it is gone at street level.
// Every fifth line is bold and carries its height. Zoomed out the thin ones would merge, so they fade in.
const isBold = ['==', ['%', ['get', 'height'], 50], 0];
const contourLayers = (colors) => [
  {
    id: 'contours', type: 'line', source: 'contours', minzoom: 11.5, filter: ['!', isBold],
    paint: { 'line-color': colors.contour, 'line-width': 0.8, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.5, 0, 12.5, 0.4] },
  },
  {
    id: 'contours-bold', type: 'line', source: 'contours', minzoom: 9, filter: isBold,
    paint: { 'line-color': colors.contour, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 1.8], 'line-opacity': 0.6 },
  },
];
// The letters come from the street style, so there are none without it.
const contourLabelLayer = (colors) => ({
  id: 'contour-heights', type: 'symbol', source: 'contours', minzoom: 11.5, filter: isBold,
  layout: {
    'symbol-placement': 'line', 'symbol-spacing': 350, 'text-field': ['concat', ['to-string', ['get', 'height']], ' m'],
    'text-font': ['Noto Sans Regular'], 'text-size': 12,
  },
  paint: { 'text-color': colors.text, 'text-halo-color': colors.halo, 'text-halo-width': 1.4 },
});

const buildingsLayer = (colors, id) => ({
  id, type: 'fill-extrusion', source: id, 'source-layer': 'buildings',
  // All start at zoom 13. As in the z13 tiles, only the large blocks are drawn below zoom 14. MapLibre leaves
  // out far tiles below zoom 13 by itself; the filter says so too because pickRay.js finds blocks with it.
  minzoom: 13,
  ...(id in WIDE_BUILDINGS_SOURCES ? { filter: ['step', ['zoom'], false, 13, ['get', 'large'], 14, true] } : {}),
  paint: {
    'fill-extrusion-height': rising(13, 0, 14, ['case', ['boolean', ['get', 'large'], false], ['get', 'height'], 0], 15, ['get', 'height']),
    'fill-extrusion-color': ['case',
      ['boolean', ['feature-state', 'picked'], false], colors.picked,
      ['boolean', ['feature-state', 'flooded'], false], colors.flooded,
      ['get', 'estimated'], colors.estimated,
      ['interpolate', ['linear'], ['get', 'height'], 4, colors.low, 45, colors.tall]],
  },
});

/** The whole style from the view state (cityLayers.js) and the OpenFreeMap style (null without streets). */
export function cityStyle(viewState, basemap) {
  const state = { ...viewState, hasStreets: Boolean(basemap) };
  const colors = cityColors(state.nightMode);
  const base = (basemap?.layers ?? [{ id: 'background', type: 'background' }])
    .map((layer) => basemapLayer(layer, colors)).filter(Boolean);
  const isWater = (layer) => layer['source-layer'] === 'water' || layer['source-layer'] === 'waterway';
  const land = base.filter((layer) => layer.type !== 'symbol' && layer['source-layer'] !== 'transportation' && !isWater(layer));
  const water = base.filter((layer) => layer.type !== 'symbol' && isWater(layer));
  const streets = base.filter((layer) => layer.type !== 'symbol' && layer['source-layer'] === 'transportation')
    .map((layer) => (state.elsewhere && layer.type === 'line' ? { ...layer, paint: { ...layer.paint, 'line-opacity': FAINT_FROM_AFAR } } : layer));
  const labels = base.filter((layer) => layer.type === 'symbol' && (state.elsewhere || !CITY_LABEL.test(layer.id)))
    .map((layer) => (state.elsewhere && TOWN_LABEL.test(layer.id) ? layer : { ...layer, minzoom: Math.max(layer.minzoom ?? 0, 13.5) }))
    .map((layer) => (state.water ? withoutLochNames(layer) : layer));
  // Street names lie on the ground, so buildings must cover them.
  const isStreetName = (layer) => layer['source-layer'] === 'transportation_name';
  const slots = CITY_LAYERS.map((module) => module.layers(state));
  const slot = (name) => slots.flatMap((layers) => layers[name] ?? []);

  return {
    version: 8,
    // MapLibre redraws the ground draped on the terrain when a paint transition starts, not when it
    // ends, so a fade would leave the old colours (Night mode, a new flood extent) on the map.
    transition: { duration: 0, delay: 0 },
    ...(basemap ? { glyphs: basemap.glyphs, sprite: basemap.sprite } : {}),
    sources: Object.assign(
      {
        ...(basemap ? { openmaptiles: basemap.sources.openmaptiles } : {}),
        terrain: absolute(TERRAIN_SOURCE),
        contours: { type: 'geojson', data: window.location.origin + CONTOURS_PATH },
        buildings: absolute(BUILDINGS_SOURCE),
        ...Object.fromEntries(Object.entries(WIDE_BUILDINGS_SOURCES).map(([id, source]) => [id, absolute(source)])),
      },
      ...CITY_LAYERS.map((module) => module.sources(state)),
    ),
    ...(state.hills ? { terrain: TERRAIN } : {}),
    light: { anchor: 'map', position: [1.4, 215, 48], intensity: state.nightMode ? 0.28 : 0.42, color: state.nightMode ? '#e6e2ee' : '#ffffff' },
    sky: {
      'sky-color': colors.sky, 'horizon-color': colors.horizon, 'fog-color': colors.horizon,
      'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75,
    },
    layers: [
      ...land,
      ...slot('ground'),
      // Over the ward colours, under water, streets and buildings: shade, not data.
      hillshadeLayer(colors),
      ...contourLayers(colors),
      ...water,
      ...streets,
      ...slot('overStreets'),
      ...(state.hasStreets ? [contourLabelLayer(colors)] : []),
      ...labels.filter(isStreetName),
      ...(state.elsewhere ? [] : BUILDING_LAYERS.map((id) => buildingsLayer(colors, id))),
      ...slot('above'),
      ...labels.filter((layer) => !isStreetName(layer)),
      ...slot('labels'),
    ],
  };
}
