import { describe, expect, it } from 'vitest';
import { createDriving, roadOf } from './drive';
import { createFleet } from './tracks';
import { curveOf, exitsOf, junctionsOf } from './turns';

const always = { weekday: Array(24).fill(0.05), weekend: Array(24).fill(0.05) };
const none = { van: 0, lorry: 0, bus: 0 };
const line = (p, flow, more = {}) => ({ m: 0, p, r: [p.length / 3, flow, 36, 150, 1, 0], ...more });
const file = (...lines) => ({
  origin: [-4.2518, 55.8609], step: 0.5, run: Array(6).fill(''), hours: { street: always, motorway: always }, cycle_s: 80, mix: { street: none, motorway: none }, lines,
});
/** A side street that comes from the west and ends at a main road, which runs from south to north. */
const SIDE_STREET = [0, 0, 0, 1000, 0, 0];
const MAIN_ROAD = [1000, -800, 0, 0, 800, 0, 0, 800, 0];
const AWAY = [1000, 0, 0, 1000, 0, 0];
const NEAR = [0, -400, 1000, 400];

function drive(...lines) {
  const fleet = createFleet('cars', file(...lines));
  const rates = (road) => fleet.rates('weekday', 8, road);
  const driving = createDriving(fleet);
  let time = 800;
  driving.look(NEAR, time, rates, true);
  return {
    fleet, driving,
    on: (track) => driving.cars().filter((car) => car.wanted && car.track === fleet.tracks[track]),
    go(seconds, each = () => {}) {
      for (let left = seconds; left > 0; left -= 0.1) {
        time += 0.1;
        driving.run(time, 0.1, rates);
        each(time);
      }
    },
  };
}
function exitsIn(...lines) {
  const { tracks } = createFleet('cars', file(...lines));
  const shapes = new Map(tracks.map((track) => [track, roadOf(track)]));
  const shapeOf = (track) => shapes.get(track);
  return { tracks, exits: exitsOf(junctionsOf(tracks, shapeOf), shapeOf) };
}

describe('where cars turn', () => {
  it('finds the end of a street on the road that passes it, and who has to be let by', () => {
    const { tracks: [side, main, back], exits } = exitsIn(line(SIDE_STREET, 2000), line(MAIN_ROAD, 6000), line([1000, 800, 0, 0, -800, 0, 0, -800, 0], 6000));
    const [{ from, ways }] = exits.get(side);
    expect(from.kind).toBe('end');
    expect(ways.map(({ to }) => to.track)).toEqual([main, back]);
    const [left, right] = ways;
    expect(left.angle).toBeCloseTo(Math.PI / 2, 1);
    expect(left.others).toEqual([]);
    expect(right.angle).toBeCloseTo(-Math.PI / 2, 1);
    expect(right.others.map(({ track }) => track)).toEqual([main]);
  });

  it('never turns a car back the way it came', () => {
    const { exits } = exitsIn(line(SIDE_STREET, 2000), line([1000, 0, 0, -1000, 0, 0], 2000));
    expect(exits.size).toBe(0);
  });

  it('looks no further than the streets it is asked about', () => {
    const { tracks } = createFleet('cars', file(line(SIDE_STREET, 2000), line(MAIN_ROAD, 6000)));
    expect(junctionsOf(tracks, roadOf, [0, -10, 100, 10])).toEqual([]);
    expect(junctionsOf(tracks, roadOf, [400, -10, 600, 10])).toHaveLength(1);
  });

  it('curves from one lane into the other without a corner, and takes a sharp turn slowly', () => {
    const [a, b] = [{ x: 0, y: 0, z: 1, east: 1, north: 0 }, { x: 10, y: 10, z: 2, east: 0, north: 1 }];
    const curve = curveOf(a, b);
    expect(curve.at(0)).toEqual(expect.objectContaining({ x: 0, y: 0, z: 1, east: 1, north: 0 }));
    expect(curve.at(1).x).toBeCloseTo(10, 6);
    expect(curve.at(1).north).toBeCloseTo(1, 6);
    expect(curve.length).toBeCloseTo((Math.PI / 2) * 10, 0);
    expect(Math.hypot(curve.at(0.5).x, curve.at(0.5).y - 10)).toBeCloseTo(10, 1);
    expect(curve.speed).toBeLessThan(8);
    expect(curveOf(a, { ...a, x: 20 }).speed).toBe(Infinity);
  });
});

describe('turning cars', () => {
  it('turn at the end of their street and drive on, instead of fading away', () => {
    const road = drive(line(SIDE_STREET, 3000), line(MAIN_ROAD, 3000));
    let [turned, ended, before] = [0, 0, new Set()];
    road.go(300, () => {
      const now = new Set(road.on(1).filter(({ look, s }) => s > 440 && look < road.fleet.tracks[0].movers).map(({ look }) => look));
      turned += [...now].filter((look) => !before.has(look)).length;
      before = now;
      ended += road.on(0).filter(({ s }) => s > 498).length;
    });
    expect(turned).toBeGreaterThan(8);
    expect(ended).toBe(0);
  });

  it('take the places of those who are due on a street that begins there, so that it carries no more', () => {
    const joined = drive(line(SIDE_STREET, 6000), line(AWAY, 6000));
    const alone = drive(line(AWAY, 6000));
    const count = (road, track) => {
      const seen = new Set();
      road.go(100);
      road.go(600, () => road.on(track).forEach(({ i, s }) => { if (s > 200 && s < 230) seen.add(i); }));
      return seen.size;
    };
    expect(Math.abs(count(joined, 1) - count(alone, 0))).toBeLessThan(6);
  });

  it('let the main road go first, and never drive into anybody on it', () => {
    const road = drive(line(SIDE_STREET, 3000), line(MAIN_ROAD, 9000));
    let waited = 0;
    road.go(300, () => {
      waited += road.on(0).some(({ turn, v }) => turn && v < 0.5) ? 0.1 : 0;
      const cars = road.on(1).filter(({ curve }) => !curve).sort((a, b) => b.s - a.s);
      for (let at = 1; at < cars.length; at += 1) expect(cars[at - 1].s - cars[at].s).toBeGreaterThan((cars[at - 1].length + cars[at].length) / 2);
    });
    expect(waited).toBeGreaterThan(3);
  });

  it('are drawn on their curve, without a jump', () => {
    const road = drive(line(SIDE_STREET, 3000), line(MAIN_ROAD, 600));
    const view = { matrix: new Float64Array([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), centre: [500, 0], hills: false, close: [0.75, 1.15], boost: { pixels: 2.7, most: 2.2 }, pixels: 3 };
    /** The same car can set off again while it is still about: more than 50 m away that is another one. */
    let before = new Map();
    let [turned, furthest] = [0, 0];
    road.go(120, () => {
      const now = new Map();
      road.driving.draw(view, (sort, x, y, z, scale, east, north, slope, tint) => now.set(tint, { x, y, east, north }));
      for (const [tint, { x, y, east, north }] of now) {
        const last = before.get(tint);
        const moved = last ? Math.hypot(x - last.x, y - last.y) : 0;
        if (moved < 50) furthest = Math.max(furthest, moved);
        if (east > 0.3 && Math.abs(north) > 0.3) turned += 1;
      }
      before = now;
    });
    expect(turned).toBeGreaterThan(20);
    expect(furthest).toBeLessThan(1.3);
  });
});
