import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CITIES } from '../cities';
import { CAR_MODELS, CAR_SHADOWS, PEOPLE_MODELS, VERTEX } from './models';
import { LAYER, addMoving, hurry, matrixFrom, shareThatFits } from './movingLayer';
import { LANE_M, place, shareApart } from './place';
import { crowdText } from './crowd';
import { filesIn } from './useMoving';
import { SAMPLE, clockOf, createFleet, timetable, unpack } from './tracks';

const flat = (value) => ({ weekday: Array(24).fill(value), weekend: Array(24).fill(value / 2) });
const quietNight = { weekday: Array.from({ length: 24 }, (_, hour) => (hour < 6 ? 0.01 : 0.05)), weekend: Array(24).fill(0.04) };
/** A street 1,200 m due east at 36 km/h: two lanes, 36,000 vehicles a day. */
const STREET = {
  origin: [-4.2518, 55.8609], step: 0.5, run: ['points', 'vehicles_a_day', 'km_h', 'side_cm', 'lanes', 'estimated'],
  hours: { street: quietNight, motorway: quietNight }, mix: { street: { van: 0.1, lorry: 0.1, bus: 0.1 }, motorway: { van: 0.1, lorry: 0.1, bus: 0 } },
  lines: [{ m: 0, p: [0, 0, 20, 1200, 0, 0, 1200, 0, 0], r: [3, 36_000, 36, 150, 2, 0] }],
};
const PEOPLE = {
  origin: STREET.origin, step: 0.5, km_h: 4.8, run: ['points', 'night_people_a_km', 'day_people_a_km', 'shops_a_km', 'pavement'], pavements: [[0, 0], [40, 0], [71, 1]],
  walking: flat(0.02), out: flat(0.5), shoppers: flat(0), lines: [{ p: [0, 0, 0, 2000, 0, 0], r: [2, 1000, 3000, 50, 1] }],
};
const WIDE = { matrix: new Float64Array([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), centre: [600, 0], near: [-1000, -1000, 1000, 1000], hills: true, close: [0.75, 1.15], boost: { pixels: 2.7, most: 2.2 } };

function picture(fleet, { hour = 8, day = 'weekday', time = 0, pixels = 2, share = 1 } = {}) {
  const [flows, shapes] = [[], []];
  const inView = place(fleet, { time, share, tail: 40, rates: (road) => fleet.rates(day, hour, road), view: { ...WIDE, pixels, near: [-1000, -1000, 3000, 1000] } }, {
    flow: (points, alpha) => flows.push({ points: [...points], alpha }),
    model: (sort, x, y, z, scale, east, north) => shapes.push({ sort, x, y, z, scale, east, north }),
  });
  return { flows, shapes, inView };
}

describe('the timetable', () => {
  it('unpacks a line into metres and samples it once a second at its speed', () => {
    const [line] = unpack(STREET);
    expect(line.points).toEqual([[0, 0, 10], [600, 0, 10], [1200, 0, 10]]);
    const samples = timetable(line, 1, () => ({ speed: 10, side: 1.5, first: 5, second: 0, third: 2 }));
    expect(samples.length / SAMPLE).toBe(120);
    expect([...samples.slice(70 * SAMPLE, 71 * SAMPLE)]).toEqual([700, 0, 10, 1.5, 5, 0, 2, 0]);
  });

  it('knows when it passes a light, over runs of different speeds', () => {
    const [line] = unpack({ ...STREET, lines: [{ p: [0, 0, 0, 1200, 0, 0, 1200, 0, 0], r: [2, 1, 36, 0, 1, 0, 1, 1, 72, 0, 1, 0], s: [300, 5, 40, 800, 9, 30], b: [100] }] });
    expect([line.lights, line.stops]).toEqual([[[300, 5, 40], [800, 9, 30]], [100]]);
    const { passed, ends } = clockOf(line, [300, 800], (run) => ({ speed: run[2] / 3.6 }));
    expect(passed.map(Math.round)).toEqual([30, 70]);
    expect(ends.map(Math.round)).toEqual([60, 90]);
  });

  it('refuses a file that is not in this form', () => {
    expect(() => createFleet('cars', { ...STREET, lines: [{ p: [1, 2], r: [] }] })).toThrow('not as expected');
    expect(() => createFleet('cars', { ...STREET, hours: { street: { weekday: [1], weekend: [1] } } })).toThrow('not as expected');
  });
});

describe('a file from elsewhere in the UK', () => {
  const FLAT = {
    ...STREET, axes: 2, hours: { town: quietNight, Central: flat(0.05) },
    lines: [{ h: 'town', p: [0, 0, 1200, 0, 1200, 0], r: [3, 36_000, 36, 150, 2, 0] }, { h: 'Central', p: [0, 80, 2400, 0], r: [2, 36_000, 36, 150, 2, 0] }],
  };

  it('is of flat ground, and each street keeps the hours of its own place', () => {
    const fleet = createFleet('cars', FLAT);
    expect(unpack(FLAT)[0].points).toEqual([[0, 0, 0], [600, 0, 0], [1200, 0, 0]]);
    expect(fleet.tracks.map(({ road }) => road)).toEqual(['town', 'Central']);
    const at = (hour) => picture(fleet, { hour }).shapes.length;
    expect(at(8) / 60).toBeCloseTo(2, 0);
    expect(at(1) / 60).toBeCloseTo(1.2, 0);
  });

  it('must hold the hours that its streets name', () => {
    expect(() => createFleet('cars', { ...FLAT, hours: { town: quietNight } })).toThrow('hours');
  });

  it('is asked for when its streets are in view, the nearest first', () => {
    const index = [[10, 1, 1, 0, 50, 1, 51], [10, 2, 1, 1, 50, 2, 51], [11, 9, 9, 5, 50, 6, 51]];
    expect(filesIn(index, [0.9, 50.1, 1.6, 50.9])).toEqual(['10-2-1', '10-1-1']);
    expect(filesIn(index, [0.9, 50.1, 1.6, 50.9], 1)).toEqual(['10-2-1']);
    expect(filesIn(index, [3, 50, 4, 51])).toEqual([]);
  });

  /** Their page says so: see MovingKey. */
  const NO_WALKERS = ['aberdeen', 'dundee'];

  it('has walkers in every other city, fewer at 01:00 than at 12:00', () => {
    const { people } = JSON.parse(readFileSync('public/data/moving/index.json', 'utf8'));
    for (const { id, centre: [lon, lat] } of CITIES.filter((city) => !['glasgow', ...NO_WALKERS].includes(city.id))) {
      const codes = filesIn(people, [lon - 0.01, lat - 0.005, lon + 0.01, lat + 0.005]);
      expect(codes, id).not.toEqual([]);
      const { closer, crowd } = createFleet('people', JSON.parse(readFileSync(`public/data/moving/people/${codes[0]}.json`, 'utf8')));
      expect(closer).toBe(true);
      expect(crowd.at('weekday', 12) / crowd.at('weekday', 1), id).toBeGreaterThan(5);
    }
  });

  it('is in the index, and quieter at 01:00 than at 12:00 in every city', () => {
    const { cars } = JSON.parse(readFileSync('public/data/moving/index.json', 'utf8'));
    for (const { id, centre: [lon, lat] } of CITIES.filter((city) => city.id !== 'glasgow')) {
      const codes = filesIn(cars, [lon - 0.01, lat - 0.01, lon + 0.01, lat + 0.01]);
      expect(codes, id).not.toEqual([]);
      const { crowd } = createFleet('cars', JSON.parse(readFileSync(`public/data/moving/cars/${codes[0]}.json`, 'utf8')));
      expect(crowd.at('weekday', 12) / crowd.at('weekday', 1), id).toBeGreaterThan(3);
      expect(crowd.at('weekday', 12), id).toBeGreaterThan(1000);
    }
  });
});

describe('how many there are', () => {
  it('has as many cars on a street as its flow and speed make', () => {
    const fleet = createFleet('cars', STREET);
    const onStreet = (options) => picture(fleet, options).shapes.length;
    expect(onStreet({ hour: 8 })).toBeGreaterThan(52);
    expect(onStreet({ hour: 8 })).toBeLessThanOrEqual(60);
    expect(onStreet({ hour: 3 })).toBeGreaterThan(8);
    expect(onStreet({ hour: 3 })).toBeLessThan(14);
  });

  it('has as many walkers as the people who are there and the share of them that walks', () => {
    const { inView } = picture(createFleet('people', PEOPLE), { pixels: 0.5 });
    expect(inView).toBeGreaterThan(35);
    expect(inView).toBeLessThanOrEqual(40);
  });

  it('is the same picture each time', () => {
    expect(picture(createFleet('cars', STREET))).toEqual(picture(createFleet('cars', STREET)));
  });

  it('thins the flow, never the cars close by, and still says how many there would be', () => {
    const fleet = createFleet('cars', STREET);
    const all = picture(fleet, { pixels: 0.1 });
    const some = picture(fleet, { pixels: 0.1, share: 0.5 });
    expect(some.flows.length).toBeLessThan(all.flows.length * 0.7);
    expect(some.inView).toBeGreaterThan(all.inView * 0.6);
    expect(picture(fleet, { share: 0 }).shapes).toHaveLength(picture(fleet).shapes.length);
  });
});

describe('where they are', () => {
  it('keeps to the left, each in a lane, facing the way it goes', () => {
    const { shapes } = picture(createFleet('cars', STREET));
    expect(new Set(shapes.map(({ y }) => Number(y.toFixed(2))))).toEqual(new Set([1.5, 1.5 + LANE_M]));
    for (const { east, north, z } of shapes) expect([east, Math.abs(north), z]).toEqual([1, 0, 10]);
  });

  it('moves a car by its speed', () => {
    const fleet = createFleet('cars', STREET);
    const nearest = (shapes, x) => Math.min(...shapes.map((shape) => Math.abs(shape.x - x)));
    const [before, after] = [picture(fleet).shapes, picture(fleet, { time: 2 }).shapes];
    const middle = before.filter(({ x }) => Math.abs(x) < 300);
    for (const { x } of middle) expect(nearest(after, x + 20)).toBeLessThan(0.01);
  });

  it('draws a flow from tail to head from far off, and shapes from close by', () => {
    const fleet = createFleet('cars', STREET);
    const far = picture(fleet, { pixels: 0.2 });
    expect(far.shapes).toEqual([]);
    for (const { points } of far.flows) expect(points.at(-3)).toBeGreaterThanOrEqual(points[0]);
    expect(picture(fleet).flows).toEqual([]);
  });

  it('has more walkers where the shops are, when shoppers come', () => {
    const come = createFleet('people', { ...PEOPLE, shoppers: flat(1) });
    expect(picture(come, { pixels: 0.5 }).inView).toBeGreaterThan(picture(createFleet('people', PEOPLE), { pixels: 0.5 }).inView);
  });

  it('has walkers go at their own pace, and some side by side', () => {
    const { pace, phase, side, size } = createFleet('people', PEOPLE);
    const average = pace.reduce((sum, value) => sum + value, 0) / size;
    expect(average).toBeGreaterThan(0.9);
    expect(average).toBeLessThan(1.1);
    expect(Math.max(...pace) - Math.min(...pace)).toBeGreaterThan(0.2);
    const beside = [...phase].map((value, i) => i).filter((i) => i && phase[i] === phase[i - 1]);
    expect(beside.length).toBeGreaterThan(size * 0.1);
    for (const i of beside) expect([Math.abs(side[i] - side[i - 1]).toFixed(2), pace[i]]).toEqual(['0.65', pace[i - 1]]);
  });

  it('keeps walkers off the lanes of a wide road, and off the strip between its two halves', () => {
    const lines = [{ p: [0, 0, 0, 2000, 0, 0], r: [2, 1000, 3000, 50, 2] }];
    const { shapes } = picture(createFleet('people', { ...PEOPLE, lines }), { pixels: 3 });
    for (const { y } of shapes) expect(y).toBeGreaterThan(7.5);
    expect(new Set(shapes.map(({ east }) => Math.round(east)))).toEqual(new Set([-1, 1]));
  });

  it('has people walk both ways, on both sides', () => {
    const fleet = createFleet('people', PEOPLE);
    const { shapes } = picture(fleet, { pixels: 3 });
    expect(new Set(shapes.map(({ east }) => Math.round(east)))).toEqual(new Set([-1, 1]));
    for (const { y } of shapes) expect(Math.abs(y)).toBeGreaterThan(4);
  });
});

describe('the committed files', () => {
  const load = (name) => JSON.parse(readFileSync(`public/data/city3d/${name}.json`, 'utf8'));
  it.each([['cars', 'traffic', 15_000, 40_000], ['people', 'people', 50_000, 90_000]])('makes a fleet of %s', (kind, name, least, most) => {
    const fleet = createFleet(kind, load(name));
    expect(fleet.size).toBeGreaterThan(least);
    expect(fleet.size).toBeLessThan(most);
    expect(fleet.phase.every(Number.isFinite)).toBe(true);
  });
});

describe('day and night', () => {
  const load = (name) => JSON.parse(readFileSync(`public/data/city3d/${name}.json`, 'utf8'));
  const cars = createFleet('cars', load('traffic'));
  const people = createFleet('people', load('people'));

  it('has far fewer out at 01:00 than at 12:00', () => {
    for (const { crowd } of [cars, people]) {
      expect(crowd.at('weekday', 12) / crowd.at('weekday', 1)).toBeGreaterThan(10);
      expect(crowd.most).toBeGreaterThanOrEqual(crowd.at('weekday', 12));
    }
  });

  it('counts the same crowd as the map draws', () => {
    const fleet = createFleet('cars', STREET);
    expect(fleet.crowd.at('weekday', 8)).toBeCloseTo(60, 0);
    expect(picture(fleet).shapes.length / 60).toBeCloseTo(1, 1);
  });

  it('says it beside the key', () => {
    const moving = { cars, people: { crowd: null } };
    expect(crowdText(moving, { hour: 1, day: 'weekday' })).toBe('At 01:00: 8% of the traffic of the busiest hour.');
    expect(crowdText({ ...moving, people }, { hour: 12, day: 'weekday' })).toMatch(/^At 12:00: 79% of the traffic and \d+% of the walkers of the busiest hour\.$/);
    expect(crowdText({ cars: { crowd: null }, people: { crowd: null } }, { hour: 1, day: 'weekday' })).toBeNull();
  });

  it('thins them by the same share at every hour, so that a full map does not hide the difference', () => {
    const most = 100;
    const shown = (day, hour) => shareThatFits(most, [{ inView: cars.crowd.at(day, hour), crowd: cars.crowd, rates: (road) => cars.rates(day, hour, road) }]) * cars.crowd.at(day, hour);
    expect(shown('weekday', 12) / shown('weekday', 1)).toBeGreaterThan(10);
    expect(shown('weekday', 8)).toBeLessThanOrEqual(most);
  });
});

describe('the shapes', () => {
  it('has a shape and a shadow for every sort, standing on the ground, with its faces outwards', () => {
    expect(CAR_MODELS).toHaveLength(6);
    expect(CAR_SHADOWS).toHaveLength(6);
    for (const model of [...CAR_MODELS, ...PEOPLE_MODELS]) {
      const corners = Array.from({ length: model.length / VERTEX }, (_, i) => model.subarray(i * VERTEX, (i + 1) * VERTEX));
      expect(Math.min(...corners.map(([, , z]) => z))).toBeGreaterThanOrEqual(-0.001);
      const roof = corners.filter(([, , z, , , up, material]) => z > 0.9 && Math.abs(up) > 0.9 && material === 0);
      expect(roof.filter(([, , , , , up]) => up > 0).length).toBeGreaterThan(0);
    }
  });
});

describe('the layer', () => {
  const FLEET = createFleet('cars', STREET);
  let frames;
  function fakeMap() {
    const handlers = {};
    const map = {
      zoom: 14, layers: ['ground', 'buildings', 'signs'], repaints: 0,
      getZoom: () => map.zoom, getCanvas: () => ({ clientWidth: 1200, clientHeight: 800 }), getCenter: () => map.centre, centre: { lng: -4.25, lat: 55.86 },
      getBounds: () => ({ toArray: () => [[map.centre.lng - 0.05, map.centre.lat - 0.02], [map.centre.lng + 0.05, map.centre.lat + 0.02]] }),
      on: (type, handler) => { handlers[type] = handler; }, off: (type) => { delete handlers[type]; },
      emit: (type) => handlers[type]?.(),
      getLayersOrder: () => map.layers, getLayer: (id) => (map.layers.includes(id) ? { id, type: id === 'buildings' ? 'fill-extrusion' : 'symbol' } : undefined),
      addLayer: ({ id }, above) => map.layers.splice(map.layers.indexOf(above), 0, id),
      moveLayer: (id, above) => {
        map.layers = map.layers.filter((known) => known !== id);
        map.layers.splice(map.layers.indexOf(above), 0, id);
      },
      removeLayer: (id) => { map.layers = map.layers.filter((known) => known !== id); },
      triggerRepaint: () => { map.repaints += 1; },
    };
    return map;
  }
  const run = (from, to) => {
    for (let at = from; at < to; at += 16) for (const frame of frames.splice(0)) frame(at);
  };
  const state = (change = {}) => ({ nightMode: false, elsewhere: false, moving: { cars: [FLEET], people: null, hour: 8, day: 'weekday', still: false, ...change } });

  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lies over the blocks and under the signs, also after a style put it elsewhere', () => {
    const map = fakeMap();
    const moving = addMoving(map);
    moving.sync({ moving: null });
    expect(map.layers).not.toContain(LAYER);
    moving.sync(state());
    expect(map.layers).toEqual(['ground', 'buildings', LAYER, 'signs']);
    map.layers = [LAYER, 'ground', 'buildings', 'signs'];
    moving.sync(state());
    expect(map.layers).toEqual(['ground', 'buildings', LAYER, 'signs']);
  });

  it('draws while it moves, and stops when off, where it has no streets, or too far out', () => {
    const map = fakeMap();
    const moving = addMoving(map);
    moving.sync(state());
    run(1000, 2000);
    expect(map.repaints).toBeGreaterThan(30);
    expect(frames).toHaveLength(1);
    map.centre = { lng: -1.55, lat: 53.8 };
    run(2000, 2100);
    expect(frames).toHaveLength(0);
    map.centre = { lng: -4.25, lat: 55.86 };
    map.emit('move');
    run(2060, 2100);
    expect(frames).toHaveLength(1);
    map.zoom = 9;
    run(2100, 2200);
    expect(frames).toHaveLength(0);
    map.zoom = 14;
    map.emit('move');
    run(2200, 2300);
    expect(frames).toHaveLength(1);
    moving.sync({ moving: null });
    run(2300, 5000);
    expect(frames).toHaveLength(0);
  });

  it('stands still for a reader who wants less motion', () => {
    const map = fakeMap();
    addMoving(map).sync(state({ still: true }));
    run(1000, 2000);
    expect(frames).toHaveLength(0);
    expect(map.repaints).toBe(1);
  });

  it('runs in real time close by and faster from high up', () => {
    expect(hurry('cars', 4)).toBe(1);
    expect(hurry('cars', 0.3)).toBeGreaterThan(5);
    expect(hurry('people', 0.001)).toBe(90);
  });

  it('leaves gaps in the flow of a busy street from high up, and none out of a quiet or close one', () => {
    const [everySecond, everyMinute] = [1, 1 / 60];
    const gap = (full, size) => (11 * size) / (full * shareApart(42, 11, full, size));
    expect(gap(everySecond, 0.05)).toBeCloseTo(42, 6);
    expect(shareApart(42, 11, everyMinute, 0.1)).toBe(1);
    expect(shareApart(42, 11, everySecond, 4)).toBe(1);
    expect(shareApart(0, 1.33, everySecond, 0.05)).toBe(1);
  });

  it('keeps the night as much emptier than the day with those gaps as without', () => {
    const [km24, all] = [48_000, [-1e5, -1e5, 1e5, 1e5]];
    const fleet = createFleet('cars', { ...STREET, lines: [{ m: 0, p: [0, 0, 20, km24, 0, 0], r: [2, 36_000, 36, 150, 2, 0] }] });
    const matrix = new Float64Array([1e-5, 0, 0, 0, 0, 1e-5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    const drawn = (hour, apart) => {
      let sum = 0;
      place(fleet, { time: 0, share: 1, tail: 34, apart, rates: (road) => fleet.rates('weekday', hour, road), view: { ...WIDE, matrix, pixels: 0.05, near: all } }, { flow: () => { sum += 1; } });
      return sum;
    };
    expect(drawn(8, 42)).toBeLessThan(0.5 * drawn(8, 0));
    expect(drawn(8, 42)).toBeGreaterThan(20);
    expect(drawn(1, 42) / drawn(8, 42)).toBeCloseTo(drawn(1, 0) / drawn(8, 0), 1);
  });

  it('puts metres around the middle of the map onto the screen', () => {
    const main = Float64Array.from({ length: 16 }, (_, i) => (i * 7) % 5);
    const times = (m, [x, y, z]) => [0, 1, 2, 3].map((row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]);
    const [centre, metre] = [[0.49, 0.31], 1e-5];
    const direct = times(main, [centre[0] + 30 * metre, centre[1] - 40 * metre, 5 * metre]);
    times(matrixFrom(main, centre, metre), [30, 40, 5]).forEach((value, i) => expect(value).toBeCloseTo(direct[i], 9));
  });
});
