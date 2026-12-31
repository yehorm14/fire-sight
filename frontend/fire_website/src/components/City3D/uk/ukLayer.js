import { GROUND_UNDER_MOVING, MOVING_FROM, MOVING_FULLY, fadeTo, isMoving, over, rising } from '../fade';
import { LEVELS, LEVELS_ZOOM } from './london';
import { CHANCE_BANDS } from './outlook';
import { scoreExpression } from './shopPoints';
import { AREA_BANDS, AREAS_FROM, AREAS_ZOOM, COUNCIL_BANDS, bandColor, levelColor } from './ukRisk';

const colors = (nightMode) => (nightMode
  ? { line: '#1b1a1f', selected: '#ffd84d', halo: '#0f0e11', low: '#cfccd2', tall: '#f3efec' }
  : { line: '#5a3a3e', selected: '#1f1a1b', halo: '#fff', low: '#fbfcff', tall: '#bcc2cf' });

const NO_AREAS = { type: 'FeatureCollection', features: [] };
const rounded = { 'line-join': 'round' };

/** The areas come in over the councils, which go only once the areas hide them, so the ground is never bare. */
const COUNCILS_GONE = AREAS_ZOOM + 0.2;

/** From close by the ground steps back where the buildings carry the colours. */
const GROUND_UNDER_LEVELS = 0.35;
/** Where the streets carry the colours of the arrival times, whose key stands in for the risk's, the ground is only a tint. */
const GROUND_UNDER_REACH = 0.22;

/**
 * `state.uk` is null until the councils have loaded, else { shown, measure, points, chance, councils, areas, listed, bare, council, area }.
 * `chance` is the property that colours a year ahead (outlook.js), or null for the forecast in use.
 * While the wards' fires are shown it stays in the style, unseen: MapLibre then has it ready, and it can fade in.
 * `listed` holds London's buildings with a level (london.js), or null where none show. `state.levels` is the address of
 * their shapes, which cityMap.js makes out of the street map's.
 * `bare` lists the councils that need no colour of their own, because their areas are drawn.
 */
export const ukLayer = {
  id: 'uk',
  sources: ({ uk, levels }) => (uk ? {
    'uk-councils': { type: 'geojson', data: uk.councils, tolerance: 0.6 },
    'uk-areas': { type: 'geojson', data: uk.areas ?? NO_AREAS },
    ...(levels ? { 'uk-levels': { type: 'geojson', data: levels } } : {}),
  } : {}),
  layers: ({ uk, levels, nightMode, hasStreets, elsewhere, hills, reach, moving }) => {
    if (!uk) return {};
    const color = colors(nightMode);
    const near = { minzoom: AREAS_FROM };
    const arrives = [AREAS_FROM, 0, AREAS_ZOOM, 1];
    const leaves = [AREAS_FROM, 1, AREAS_ZOOM, 0];
    const fade = (kind, ...stops) => fadeTo(kind, uk.shown && over(...stops), hills);
    const outline = (id, source, filter, zooms, stops) => [
      { id: `${id}-edge`, type: 'line', source, filter, ...zooms, layout: rounded, paint: { 'line-color': color.halo, 'line-width': 6, ...fade('line', ...stops) } },
      { id, type: 'line', source, filter, ...zooms, layout: rounded, paint: { 'line-color': color.selected, 'line-width': 3, ...fade('line', ...stops) } },
    ];
    const ground = reach && elsewhere ? GROUND_UNDER_REACH : 0.85;
    const nearer = isMoving({ moving }) ? Math.min(ground, GROUND_UNDER_MOVING) : ground;
    const closeBy = Math.min(nearer, levels ? GROUND_UNDER_LEVELS : nightMode ? 0.5 : 0.75);
    const councilColor = bandColor(COUNCIL_BANDS, uk.chance ?? uk.measure, nightMode);
    return {
      ground: [
        {
          id: 'uk-council', type: 'fill', source: 'uk-councils', maxzoom: COUNCILS_GONE,
          paint: { 'fill-color': councilColor, ...fade('fill', AREAS_ZOOM, ground, COUNCILS_GONE, 0) },
        },
        {
          id: 'uk-council-near', type: 'fill', source: 'uk-councils', minzoom: AREAS_ZOOM,
          filter: ['!', ['in', ['get', 'council'], ['literal', uk.bare]]],
          paint: { 'fill-color': councilColor, ...fade('fill', AREAS_ZOOM, 0, COUNCILS_GONE, ground) },
        },
        {
          id: 'uk-area', type: 'fill', source: 'uk-areas', ...near,
          paint: {
            'fill-color': uk.chance ? bandColor(CHANCE_BANDS, uk.chance, nightMode) : bandColor(AREA_BANDS, scoreExpression(uk.measure, uk.points), nightMode),
            ...fadeTo('fill', uk.shown && uk.areas && over(AREAS_FROM, 0, AREAS_ZOOM, ground, MOVING_FROM, ground, MOVING_FULLY, nearer, 13, nearer, 16, closeBy), hills),
          },
        },
      ],
      overStreets: [
        {
          id: 'uk-council-line', type: 'line', source: 'uk-councils', maxzoom: AREAS_ZOOM,
          paint: { 'line-color': color.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 9, 1.2], ...fade('line', ...leaves) },
        },
        {
          id: 'uk-area-line', type: 'line', source: 'uk-areas', ...near,
          paint: {
            'line-color': color.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.2, 13, 1.2],
            ...fade('line', AREAS_FROM, 0, AREAS_ZOOM, 0.3 * ground, 12, ground),
          },
        },
        ...outline('uk-council-selected', 'uk-councils', ['==', ['get', 'council'], uk.council ?? ''], { maxzoom: AREAS_ZOOM }, leaves),
        ...outline('uk-area-selected', 'uk-areas', ['==', ['get', 'area'], uk.area ?? ''], near, arrives),
      ],
      above: hasStreets && elsewhere ? [{
        id: 'uk-buildings', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
        paint: {
          'fill-extrusion-height': rising(14, 0, 15, ['get', 'render_height']),
          'fill-extrusion-base': rising(14, 0, 15, ['get', 'render_min_height']),
          'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'render_height'], 4, color.low, 45, color.tall],
        },
      }, ...(levels ? [{
        id: 'uk-levels', type: 'fill-extrusion', source: 'uk-levels', minzoom: LEVELS_ZOOM,
        paint: {
          'fill-extrusion-height': rising(14, 0, 15, ['get', 'height']),
          'fill-extrusion-base': rising(14, 0, 15, ['get', 'base']),
          'fill-extrusion-color': ['match', ['get', 'level'], ...LEVELS.slice(0, -1).flatMap(({ level }) => [level, levelColor(level, nightMode)]), levelColor(1, nightMode)],
        },
      }] : [])] : [],
    };
  },
  pickable: { 'uk-area': 'area', 'uk-council': 'council', 'uk-council-near': 'council' },
};
