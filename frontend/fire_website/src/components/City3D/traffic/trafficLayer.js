export const trafficLayer = {
  id: 'traffic',
  sources: ({ traffic }) => (traffic ? { traffic: { type: 'geojson', data: { type: traffic.type, features: traffic.features } } } : {}),
  layers: ({ traffic, nightMode }) => {
    if (!traffic) return {};
    const color = nightMode ? '#ffb072' : '#b4470f';
    return {
      above: [{
        id: 'traffic', type: 'circle', source: 'traffic',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'flow']], 0, 4, 30, 17],
          'circle-color': color,
          'circle-opacity': ['case', ['>', ['get', 'flow'], 0], 0.78, 0],
          'circle-stroke-color': ['case', ['>', ['get', 'flow'], 0], nightMode ? '#0c1017' : '#fcfdf9', color],
          'circle-stroke-width': 1.5,
        },
      }],
    };
  },
  pickable: { traffic: 'detector' },
};
