import { expect, it, vi } from 'vitest';
import { blockPicker } from './pickRay';

const EARTH_M = 40_075_017;
const [LNG, LAT] = [-4.25, 55.86];
const degrees = (metres) => (metres / EARTH_M) * 360;
/** A place this many metres east and north of the map's centre (good to a centimetre over a few hundred metres). */
const place = (east, north) => [LNG + degrees(east) / Math.cos((LAT * Math.PI) / 180), LAT + degrees(north)];
const box = (west, south, east, north) => [[west, south], [east, south], [east, north], [west, north], [west, south]].map(([x, y]) => place(x, y));
const block = (uid, rings, height = 20) => ({ properties: { uid, height }, geometry: { type: 'Polygon', coordinates: rings } });

// 800 by 800 pixels and 1 m to a pixel at the centre, so the camera is 1200 m from it.
const PIXEL_ZOOM = Math.log2((EARTH_M * Math.cos((LAT * Math.PI) / 180)) / 512);
function mapWith(blocks, { pitch = 60, bearing = 0, closer = 0, ground = 0, terrain = () => ground } = {}) {
  const handlers = {};
  return {
    blocks,
    on: (type, handler) => { handlers[type] = handler; },
    move: () => handlers.move(),
    draw: () => handlers.render?.(),
    getCenter: () => ({ lng: LNG, lat: LAT }), getCenterElevation: () => ground,
    getZoom: () => PIXEL_ZOOM + closer, getPitch: () => pitch, getBearing: () => bearing,
    getVerticalFieldOfView: () => (2 * Math.atan(1 / 3) * 180) / Math.PI,
    getContainer: () => ({ clientWidth: 800, clientHeight: 800 }),
    queryTerrainElevation: terrain,
    getLayer: () => ({ source: 'buildings', sourceLayer: 'buildings', minzoom: 13 }), getFilter: () => true,
    querySourceFeatures: vi.fn(function read() { return this.blocks; }),
  };
}
const CENTRE = { x: 400, y: 400 };
const FAR = place(0, 5000);
const picked = (map, point = CENTRE, ground = FAR) => blockPicker(map, ['buildings'])(point, { lng: ground[0], lat: ground[1] })?.properties.uid ?? null;

it('picks the nearest block on the sight line, not one behind the camera or aside', () => {
  // Pitched 60 degrees, the camera is 1039 m south of the centre and 600 m up.
  const behind = block('behind', [box(-20, -1200, 20, -1100)], 700);
  const aside = block('aside', [box(30, -20, 60, 20)]);
  expect(picked(mapWith([behind, aside]))).toBeNull();
  expect(picked(mapWith([block('far', [box(-10, 0, 10, 20)]), behind, block('near', [box(-10, -25, 10, -5)]), aside]))).toBe('near');
});

it('ignores a block that runs from the picture back past the camera, away from where it is drawn', () => {
  const long = block('long', [[[-300, -1300], [-60, -1300], [-60, -100], [-300, -100], [-300, -1300]].map(([x, y]) => place(x, y))]);
  expect(picked(mapWith([long]))).toBeNull();
  // 200 m to the left of the centre and low in the picture it is there.
  expect(picked(mapWith([long]), { x: 200, y: 600 })).toBe('long');
});

it('sees over a low block and is stopped by a high one', () => {
  // The line falls 0.577 m each metre: 40 m south of the centre it is 23 m up.
  const low = block('low', [box(-10, -50, 10, -40)], 20);
  const beyond = block('beyond', [box(-10, -5, 10, 15)], 20);
  expect(picked(mapWith([low, beyond]))).toBe('beyond');
  expect(picked(mapWith([{ ...low, properties: { uid: 'high', height: 25 } }, beyond]))).toBe('high');
});

it('follows the bearing and stands blocks on their own ground', () => {
  const north = block('north', [box(-10, 40, 10, 50)], 20);
  // Looking south the camera is to the north, and the line is 23 to 29 m up over the block.
  const south = place(0, -5000);
  expect(picked(mapWith([north], { bearing: 180, ground: 100 }), CENTRE, south)).toBeNull();
  expect(picked(mapWith([north], { bearing: 180, ground: 100, terrain: (at) => (at[1] > LAT ? 110 : 100) }), CENTRE, south)).toBe('north');
});

it('picks nothing that the ground hides', () => {
  const house = block('house', [box(-10, -10, 10, 10)]);
  expect(picked(mapWith([house]), CENTRE, place(0, 0))).toBe('house');
  expect(picked(mapWith([house], { terrain: () => 0 }), CENTRE, place(0, -100))).toBeNull();
});

it('gives a wall that two blocks share to the one drawn last', () => {
  const inner = block('inner', [box(-10, -10, 10, 10)]);
  const outer = block('outer', [box(-10, -10, 10, 40).reverse()], 22);
  expect(picked(mapWith([inner, outer]), CENTRE)).toBe('outer');
  expect(picked(mapWith([outer, inner]), CENTRE)).toBe('inner');
});

it('looks through a courtyard, and straight down', () => {
  const court = block('court', [box(-50, -50, 50, 50), box(-30, -30, 30, 30).reverse()], 5);
  const down = { pitch: 0 };
  expect(picked(mapWith([court], down), CENTRE, place(0, 0))).toBeNull();
  expect(picked(mapWith([court], down), { x: 440, y: 400 }, place(40, 0))).toBe('court');
  expect(picked(mapWith([block('solid', [box(-5, -5, 5, 5)])], down), CENTRE, place(0, 0))).toBe('solid');
});

it('sees out of a block that the camera is inside, as the renderer draws no inner faces', () => {
  // 64 times closer the camera is 16 m back and 9 m up.
  const around = block('around', [box(-30, -30, 30, 5)], 30);
  const ahead = block('ahead', [box(-10, 8, 10, 20)], 10);
  expect(picked(mapWith([around, ahead], { closer: 6 }), { x: 400, y: 100 })).toBe('ahead');
  expect(picked(mapWith([around], { closer: 6 }), { x: 400, y: 100 })).toBeNull();
});

it('reads the tiles again when the map moves or its data changes, and not for each picture', () => {
  const map = mapWith([block('a', [box(-10, -10, 10, 10)])]);
  const pick = blockPicker(map, ['buildings']);
  const at = () => pick(CENTRE, { lng: FAR[0], lat: FAR[1] })?.properties.uid;
  expect(at()).toBe('a');
  map.draw();
  expect(at()).toBe('a');
  expect(map.querySourceFeatures).toHaveBeenCalledTimes(1);
  map.blocks = [block('b', [box(-10, -10, 10, 10)])];
  map.move();
  expect(at()).toBe('b');
  // Below the layer's first zoom nothing is drawn.
  map.getZoom = () => 12.9;
  map.move();
  expect(at()).toBeUndefined();
});

it('tells which of the buildings in one shape was hit, by the height property it is given', () => {
  const [left, right] = [box(-40, -10, -20, 10), box(-10, -10, 10, 10)];
  const both = { properties: { render_height: 20 }, geometry: { type: 'MultiPolygon', coordinates: [[left], [right]] } };
  const hit = blockPicker(mapWith([both]), ['uk-buildings'], 'render_height')(CENTRE, { lng: FAR[0], lat: FAR[1] });
  expect(hit).toMatchObject({ properties: both.properties, part: { type: 'Polygon', coordinates: [right] } });
});
