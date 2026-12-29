import { describe, expect, it } from 'vitest';
import { createDriving, roadOf } from './drive';
import { createFleet } from './tracks';
import { exitsOf, junctionsOf } from './turns';

const always = { weekday: Array(24).fill(0.05), weekend: Array(24).fill(0.05) };
const none = { van: 0, lorry: 0, bus: 0 };
const street = (p, ...runs) => ({ m: 0, p, r: runs.flatMap(([points, flow, lanes, side = 0]) => [points, flow, 36, side, lanes, 0]) });
const fleetOf = (...lines) => createFleet('cars', {
  origin: [-4.2518, 55.8609], step: 0.5, run: Array(6).fill(''), hours: { street: always, motorway: always }, cycle_s: 80, mix: { street: none, motorway: none }, lines,
});
const NEAR = [-500, -500, 500, 500];

function drive(fleet, seconds, each) {
  const rates = (road) => fleet.rates('weekday', 8, road);
  const driving = createDriving(fleet);
  driving.look(NEAR, 800, rates, true);
  for (let step = 1; step <= seconds * 10; step += 1) {
    driving.run(800 + step / 10, 0.1, rates);
    each(driving, step);
  }
}
/** How many pairs stand or drive inside each other just now. */
function pairs(driving) {
  const bodies = [];
  driving.draw({ matrix: new Float64Array([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), centre: [0, 0], near: NEAR, hills: false, pixels: 20, close: [0.75, 1.15], boost: { pixels: 0, most: 1 } },
    (sort, x, y, z, scale, east, north) => { if (scale > 0.95) bodies.push([-1.4, 0, 1.4].map((on) => [x + east * on, y + north * on])); });
  const meet = (a, b) => a.some(([x, y]) => b.some(([east, north]) => Math.hypot(x - east, y - north) < 1.4));
  return bodies.reduce((sum, body, i) => sum + bodies.slice(0, i).filter((other) => meet(body, other)).length, 0);
}
function inside(fleet, seconds) {
  let [sum, passed] = [0, 0];
  let before = new Set();
  drive(fleet, seconds, (driving, step) => {
    if (step % 5 === 0) sum += pairs(driving);
    const now = new Set(driving.cars().filter((car) => car.wanted && car.s > 250).map(({ track, i }) => `${track.from} ${i}`));
    for (const name of now) if (!before.has(name)) passed += 1;
    before = now;
  });
  return { sum, passed };
}

describe('cars that meet', () => {
  it('changes lane only beside nobody, where a road becomes narrower', () => {
    const { sum, passed } = inside(fleetOf(street([-800, 0, 0, 800, 0, 0, 800, 0, 0], [2, 22_000, 2], [1, 22_000, 1])), 200);
    expect(passed).toBeGreaterThan(30);
    expect(sum).toBe(0);
  });

  it('lets a slip road run beside the lanes that it joins, and slot in there', () => {
    const fleet = fleetOf(street([-1000, 0, 0, 1000, 0, 0, 1000, 0, 0], [3, 20_000, 2, -150]), street([-600, 100, 0, 400, -60, 0, 200, -40, 0], [3, 6000, 1]));
    const [road, slip] = fleet.tracks;
    const shapes = new Map(fleet.tracks.map((track) => [track, roadOf(track)]));
    const shapeOf = (track) => shapes.get(track);
    const { ways: [way] } = exitsOf(junctionsOf(fleet.tracks, shapeOf), shapeOf).get(slip).at(-1);
    expect(way.to.track).toBe(road);
    expect(way.beside).toBeGreaterThan(1.9);
    let joined = 0;
    drive(fleet, 200, (driving) => {
      joined = Math.max(joined, driving.on(road).filter((car) => car.arrived).length);
      expect(driving.on(slip).filter((car) => car.s > way.begins + 5 && car.turn)).toEqual([]);
    });
    expect(joined).toBeGreaterThan(0);
  });

  it('gives way where two streets cross without a light', () => {
    const { sum, passed } = inside(fleetOf(street([-800, 0, 0, 800, 0, 0, 800, 0, 0], [3, 12_000, 1]), street([0, -800, 0, 0, 800, 0, 0, 800, 0], [3, 6000, 1])), 400);
    expect(passed).toBeGreaterThan(25);
    expect(sum).toBeLessThan(3);
  });

  it('has nobody wait under a motorway', () => {
    const under = street([0, -800, 0, 0, 800, 0, 0, 800, 0], [3, 3000, 1]);
    const slowest = (motorway) => {
      let least = Infinity;
      drive(fleetOf({ ...street([-800, 0, 0, 800, 0, 0, 800, 0, 0], [3, 20_000, 1]), m: motorway }, under), 100, (driving) => {
        for (const car of driving.cars()) if (car.track.box[0] === 0 && car.wanted && Math.abs(car.s - 390) < 30) least = Math.min(least, car.v);
      });
      return least;
    };
    expect(slowest(1)).toBeGreaterThan(5);
    expect(slowest(0)).toBeLessThan(2);
  });

  it('stops nobody who is already past a car that turns off behind them', () => {
    const fleet = fleetOf(street([-800, 0, 0, 800, 0, 0, 800, 0, 0], [2, 9000, 1], [1, 4000, 1]), street([0, 0, 0, 0, 800, 0, 0, 800, 0], [3, 5000, 1]));
    const [road, side] = fleet.tracks;
    let [least, turners] = [Infinity, 0];
    drive(fleet, 120, (driving) => {
      turners = Math.max(turners, driving.on(side).filter((car) => car.curve).length);
      for (const car of driving.on(road)) if (turners && car.wanted && car.s > 440 && car.s < 600) least = Math.min(least, car.v);
    });
    expect(turners).toBeGreaterThan(0);
    expect(least).toBeGreaterThan(4);
  });
});
