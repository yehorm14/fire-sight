const SIZE = { wide: 56, high: 72 };
export const PIN = 'place-pin';

/** The ImageData of the pin. Dark, because red means fires on this map and blue means stations. */
function drawPin() {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE.wide, height: SIZE.high });
  const context = canvas.getContext('2d');
  context.scale(2, 2);
  const shape = new Path2D('M14 34.5C9 27 2.5 21 2.5 13.5a11.5 11.5 0 0 1 23 0C25.5 21 19 27 14 34.5z');
  context.lineWidth = 5;
  context.lineJoin = 'round';
  context.strokeStyle = '#fff';
  context.stroke(shape);
  context.fillStyle = '#2a1745';
  context.fill(shape);
  context.fillStyle = '#ffce4a';
  context.fill(new Path2D('M14 9a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z'));
  return context.getImageData(0, 0, SIZE.wide, SIZE.high);
}

/** `state.place` is the [lon, lat] of an open card about a point, a street or a postcode, or null. Its pin stands over everything else. */
export const placeLayer = {
  id: 'place',
  sources: ({ place }) => (place ? { place: { type: 'geojson', data: { type: 'Point', coordinates: place } } } : {}),
  layers: ({ place }) => (place ? {
    labels: [{ id: 'place', type: 'symbol', source: 'place', layout: { 'icon-image': PIN, 'icon-anchor': 'bottom', 'icon-overlap': 'always' } }],
  } : {}),
  imageIds: [PIN],
  missingImage: (id) => (id === PIN ? drawPin() : null),
  pickable: {},
};
