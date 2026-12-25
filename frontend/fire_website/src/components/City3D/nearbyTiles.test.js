import { expect, it } from 'vitest';
import { groundInView, keepNearbyTiles, withNearby } from './nearbyTiles';

class TileID {
  constructor(overscaledZ, wrap, z, x, y) { Object.assign(this, { overscaledZ, wrap, canonical: { z, x, y } }); }
}
// The view is `width` by `height` pixels, looking at a point `east` metres from the left edge of tile 12/2000/1277, half way down it.
const camera = ({ east, zoom = 18, pitch = 0, bearing = 0, width = 400, height = 400 }) => ({
  getCenter: () => ({ lng: -4.21875 + east / 62_500, lat: 55.9 }),
  getZoom: () => zoom,
  getPitch: () => pitch,
  getBearing: () => bearing,
  getVerticalFieldOfView: () => 36.87,
  getContainer: () => ({ clientWidth: width, clientHeight: height }),
});
const near = (view, options) => withNearby([new TileID(18, 0, 12, 2000, 1277)], {
  view: groundInView(camera(view)), metres: 200, minzoom: 11, hasTile: () => true, ...options,
}).slice(1).map(({ overscaledZ, canonical: { z, x, y } }) => [overscaledZ, z, x, y].join('/'));

it('keeps the tile beside the view when the view is within reach of it, at the zoom of its neighbour', () => {
  // 400 pixels are about 67 m at zoom 18, so the view ends about 34 m either side of its centre.
  expect(near({ east: 150 })).toEqual(['18/12/1999/1277']);
  expect(near({ east: 300 })).toEqual([]);
});

it('leaves out tiles that are in view, unknown to the source or of a coarse level', () => {
  // MapLibre itself decides about a tile in view: one it left out is too far away.
  expect(near({ east: 0, zoom: 14 })).not.toContain('18/12/1999/1277');
  expect(near({ east: 150 }, { hasTile: () => false })).toEqual([]);
  expect(near({ east: 150 }, { minzoom: 13 })).toEqual([]);
});

it('follows the tilt and bearing of the view', () => {
  // Metres east of the tile edge, at 55.9 degrees north.
  const reach = (bearing) => {
    const xs = groundInView(camera({ east: 0, pitch: 60, bearing })).map(([x]) => (x - 2000 / 4096) * 40_075_017 * 0.5606);
    return [Math.min(...xs), Math.max(...xs)];
  };
  // Tilted 60 degrees, the ground ahead reaches further than the ground behind.
  const [west, behind] = reach(270);
  expect(west).toBeLessThan(-2 * behind);
  expect(behind).toBeGreaterThan(0);
  const [, east] = reach(90);
  expect(east).toBeCloseTo(-west, 3);
});

it('hands MapLibre the longer list once, however often it is asked to', () => {
  const kept = [];
  class Manager {
    getSource() { return { hasTile: () => true }; }
    _updateRetainedTiles(tiles, zoom) { kept.push([tiles.length, zoom]); return 'kept'; }
  }
  const manager = new Manager();
  const map = { ...camera({ east: 150 }), style: { tileManagers: { wide: manager } } };
  keepNearbyTiles(map, ['wide', 'absent'], { metres: 200, minzoom: 11 });
  keepNearbyTiles(map, ['wide'], { metres: 200, minzoom: 11 });
  expect(manager._updateRetainedTiles([new TileID(18, 0, 12, 2000, 1277)], 18)).toBe('kept');
  expect(kept).toEqual([[2, 18]]);
});
