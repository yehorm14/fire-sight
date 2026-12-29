/** Charcoal with an ember edge, since the risk under it is red and the water blue. The key uses the same two. */
export const burntColors = (nightMode) => (nightMode
  ? { fill: '#3b1d0c', opacity: 0.6, line: '#ffa552', picked: '#ffffff' }
  : { fill: '#2a211d', opacity: 0.55, line: '#ff8a1f', picked: '#0b4a73' });

const rounded = { 'line-join': 'round' };

/** `state.burnt` is null while it is off or not loaded, else { url, picked }, with `picked` the id of the one on the card. */
export const burntLayer = {
  id: 'burnt',
  sources: ({ burnt }) => (burnt ? { burnt: { type: 'geojson', data: burnt.url, tolerance: 0.3 } } : {}),
  layers: ({ burnt, nightMode }) => {
    if (!burnt) return {};
    const color = burntColors(nightMode);
    return {
      overStreets: [
        { id: 'burnt', type: 'fill', source: 'burnt', paint: { 'fill-color': color.fill, 'fill-opacity': color.opacity } },
        {
          id: 'burnt-line', type: 'line', source: 'burnt', layout: rounded,
          paint: { 'line-color': color.line, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 9, 1.5, 13, 2.5] },
        },
        {
          id: 'burnt-picked', type: 'line', source: 'burnt', filter: ['==', ['id'], burnt.picked ?? -1], layout: rounded,
          paint: { 'line-color': color.picked, 'line-width': 4 },
        },
      ],
    };
  },
  pickable: { burnt: 'burnt' },
};
