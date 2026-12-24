import { expect, it } from 'vitest';
import { wardView } from './places';

it('frames every part of a ward, at a tilt', () => {
  const square = (x, y) => [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y]]];
  expect(wardView({ geometry: { type: 'Polygon', coordinates: square(0, 0) } }))
    .toEqual({ bounds: [[0, 0], [1, 1]], pitch: 45, bearing: 0, zoomOut: 0.2 });
  expect(wardView({ geometry: { type: 'MultiPolygon', coordinates: [square(0, 0), square(3, -2)] } }).bounds)
    .toEqual([[0, -2], [4, 1]]);
});
