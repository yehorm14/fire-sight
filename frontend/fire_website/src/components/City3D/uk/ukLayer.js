import { AREA_BANDS, AREAS_ZOOM, COUNCIL_BANDS, bandColor } from './ukRisk';

const colors = (nightMode) => (nightMode
  ? { line: '#1b1a1f', selected: '#ffd84d', halo: '#0f0e11', low: '#cfccd2', tall: '#f3efec' }
  : { line: '#5a3a3e', selected: '#1f1a1b', halo: '#fff', low: '#fbfcff', tall: '#bcc2cf' });

const NO_AREAS = { type: 'FeatureCollection', features: [] };
const rounded = { 'line-join': 'round' };

/** `state.uk` is null while the wards' fires are shown, else { measure, councils, areas, drawn, council, area }. */
export const ukLayer = {
  id: 'uk',
  sources: ({ uk }) => (uk ? {
    'uk-councils': { type: 'geojson', data: uk.councils, tolerance: 0.6 },
    'uk-areas': { type: 'geojson', data: uk.areas ?? NO_AREAS },
  } : {}),
  layers: ({ uk, nightMode, hasStreets, elsewhere }) => {
    if (!uk) return {};
    const color = colors(nightMode);
    const near = { minzoom: AREAS_ZOOM };
    const outline = (id, source, filter, zooms) => [
      { id: `${id}-edge`, type: 'line', source, filter, ...zooms, layout: rounded, paint: { 'line-color': color.halo, 'line-width': 6 } },
      { id, type: 'line', source, filter, ...zooms, layout: rounded, paint: { 'line-color': color.selected, 'line-width': 3 } },
    ];
    return {
      ground: [
        {
          // A council stays drawn whole until its areas are there to take its place.
          id: 'uk-council', type: 'fill', source: 'uk-councils',
          paint: {
            'fill-color': bandColor(COUNCIL_BANDS, uk.measure, nightMode),
            'fill-opacity': ['step', ['zoom'], 0.85, AREAS_ZOOM, ['case', ['in', ['get', 'council'], ['literal', uk.drawn]], 0, 0.85]],
          },
        },
        {
          id: 'uk-area', type: 'fill', source: 'uk-areas', ...near,
          paint: {
            'fill-color': bandColor(AREA_BANDS, `${uk.measure}_score`, nightMode),
            'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.85, 16, nightMode ? 0.5 : 0.75],
          },
        },
      ],
      overStreets: [
        {
          id: 'uk-council-line', type: 'line', source: 'uk-councils', maxzoom: AREAS_ZOOM,
          paint: { 'line-color': color.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 9, 1.2] },
        },
        {
          id: 'uk-area-line', type: 'line', source: 'uk-areas', ...near,
          paint: {
            'line-color': color.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.2, 13, 1.2],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0.3, 12, 0.8],
          },
        },
        ...outline('uk-council-selected', 'uk-councils', ['==', ['get', 'council'], uk.council ?? ''], { maxzoom: AREAS_ZOOM }),
        ...outline('uk-area-selected', 'uk-areas', ['==', ['get', 'area'], uk.area ?? ''], near),
      ],
      // Glasgow has blocks of its own, with measured heights. Elsewhere they are OpenStreetMap's.
      above: hasStreets && elsewhere ? [{
        id: 'uk-buildings', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
        paint: {
          'fill-extrusion-height': ['get', 'render_height'], 'fill-extrusion-base': ['get', 'render_min_height'],
          'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'render_height'], 4, color.low, 45, color.tall],
        },
      }] : [],
    };
  },
  pickable: { 'uk-area': 'area', 'uk-council': 'council' },
};
