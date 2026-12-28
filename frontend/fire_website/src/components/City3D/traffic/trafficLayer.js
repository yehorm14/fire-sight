export const trafficLayer = {
  id: 'traffic',
  sources: ({ traffic }) => (traffic ? { traffic: { type: 'geojson', data: { type: traffic.type, features: traffic.features } } } : {}),
  layers: ({ traffic, nightMode }) => {
    if (!traffic) return {};
    const color = '#ffd23f';
    // A dark edge by day, so that the yellow stands out from pale ground too.
    const edge = nightMode ? '#0f0e11' : '#2a2022';
    return {
      above: [{
        id: 'traffic', type: 'circle', source: 'traffic',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['sqrt', ['get', 'flow']], 0, 4, 30, 17],
          'circle-color': color,
          'circle-opacity': ['case', ['>', ['get', 'flow'], 0], 0.92, 0],
          'circle-stroke-color': ['case', ['>', ['get', 'flow'], 0], edge, nightMode ? color : edge],
          'circle-stroke-width': 1.5,
        },
      }],
    };
  },
  pickable: { traffic: 'detector' },
};
