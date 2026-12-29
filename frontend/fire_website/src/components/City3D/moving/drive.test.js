import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDriving, roadOf } from './drive';
import { createFleet } from './tracks';

const always = { weekday: Array(24).fill(0.05), weekend: Array(24).fill(0.05) };
/** A street of 1,200 m due east at 36 km/h, 300 vehicles an hour, with a light after 600 m that is red for 40 of 80 s. */
const street = (change = {}) => ({
  origin: [-4.2518, 55.8609], step: 0.5, run: Array(6).fill(''), hours: { street: always, motorway: always }, cycle_s: 80,
  mix: { street: { van: 0, lorry: 0, bus: 0 }, motorway: { van: 0, lorry: 0, bus: 0 } },
  lines: [{ m: 0, p: [0, 0, 0, 1200, 0, 0, 1200, 0, 0], r: [3, 6000, 36, 150, 1, 0], s: [600, 0, 40], ...change.line }], ...change.file,
});
const NEAR = [-500, -500, 1700, 500];
function drive(data, { hour = 8, near = NEAR } = {}) {
  const fleet = createFleet('cars', data);
  const rates = (motorway) => fleet.rates('weekday', hour, motorway);
  const driving = createDriving(fleet);
  let time = 800;
  driving.look(near, time, rates, true);
  return {
    driving, fleet,
    cars: () => driving.cars().filter(({ wanted }) => wanted).sort((a, b) => b.s - a.s),
    go(seconds, each = () => {}) {
      for (let left = seconds; left > 0; left -= 0.1) {
        time += 0.1;
        driving.run(time, 0.1, rates);
        each(time);
      }
    },
  };
}
const front = ({ s, length }) => s + length / 2;
const gaps = (cars) => cars.slice(1).map((car, i) => cars[i].s - car.s - (cars[i].length + car.length) / 2);

describe('driving', () => {
  it('queues at a red light, brake lights on, and passes at green', () => {
    const road = drive(street());
    let [queued, passedOnRed, passedOnGreen] = [0, 0, 0];
    let before = new Map();
    road.go(240, (time) => {
      const red = time % 80 >= 40;
      const cars = road.cars();
      const now = new Map(cars.map((car) => [car.i, front(car)]));
      for (const [i, at] of now) {
        if (before.get(i) < 600.5 && at >= 600.5) {
          if (red && time % 80 > 43) passedOnRed += 1;
          else passedOnGreen += 1;
        }
      }
      before = now;
      const waiting = cars.filter((car) => car.v < 0.2 && front(car) > 540 && front(car) < 600);
      if (time % 80 > 75) {
        queued = Math.max(queued, waiting.length);
        for (const { brake } of waiting) expect(brake).toBeGreaterThan(0.5);
      }
    });
    expect(queued).toBeGreaterThanOrEqual(2);
    expect(passedOnRed).toBe(0);
    expect(passedOnGreen).toBeGreaterThan(12);
  });

  it('never drives one car into another', () => {
    const road = drive(street());
    road.go(200, () => expect(Math.min(...gaps(road.cars()))).toBeGreaterThan(0));
  });

  it('lets as many through as the timetable sends', () => {
    const road = drive(street());
    road.go(80);
    const seen = new Set();
    road.go(720, () => road.cars().forEach((car) => { if (car.s > 1000 && car.s < 1100) seen.add(`${car.i}`); }));
    const { fleet } = road;
    expect(seen.size).toBeGreaterThan(fleet.size * 0.9);
    expect(road.cars().length).toBeLessThan(25);
  });

  it('has the same cars each time, and fewer at a quiet hour', () => {
    const quiet = { weekday: always.weekday.map((share, hour) => (hour === 3 ? 0.005 : share)), weekend: always.weekend };
    const data = street({ file: { hours: { street: quiet, motorway: quiet } } });
    expect(drive(data).cars()).toEqual(drive(data).cars());
    expect(drive(data, { hour: 3 }).cars().length).toBeLessThan(drive(data).cars().length / 3);
  });

  it('slows down for a bend before it gets there', () => {
    const fleet = createFleet('cars', street({ line: { p: [0, 0, 0, 1200, 0, 0, 0, 1200, 0], s: [] } }));
    const { limit, along } = roadOf(fleet.tracks[0]);
    const at = (metres) => limit[along.findIndex((s) => s >= metres)];
    expect(at(300)).toBeCloseTo(10, 1);
    expect(at(592)).toBeLessThan(7);
    expect(at(580)).toBeLessThan(9.5);
    expect(at(900)).toBeCloseTo(10, 1);
  });

  it('has a bus wait at its stops, and the others behind it', () => {
    const road = drive(street({ line: { s: [], b: [500] }, file: { mix: { street: { van: 0, lorry: 0, bus: 1 }, motorway: {} } } }));
    let waited = 0;
    road.go(200, () => { waited += road.cars().some((car) => car.v < 0.2 && Math.abs(front(car) - 500) < 4) ? 0.1 : 0; });
    expect(waited).toBeGreaterThan(9);
    expect(waited).toBeLessThan(200);
  });

  it('moves over where a lane ends', () => {
    const road = drive(street({ line: { s: [], r: [2, 6000, 36, 150, 2, 0, 1, 6000, 36, 150, 1, 0] } }));
    road.go(60);
    const lanes = (from, to) => new Set(road.cars().filter(({ s }) => s > from && s < to).map(({ lane }) => Math.round(lane)));
    expect(lanes(0, 550)).toEqual(new Set([0, 1]));
    expect(lanes(700, 1200)).toEqual(new Set([0]));
  });

  it('drives only the roads around the view', () => {
    const road = drive(street(), { near: [-100, -100, 100, 100] });
    expect(Math.max(...road.cars().map(({ s }) => s))).toBeLessThan(480);
    road.driving.look([9000, 9000, 9100, 9100], 801, () => [0, 0, 0], true);
    expect(road.driving.cars()).toEqual([]);
  });

  it('draws a car that is close, on its side of the street, facing the way it goes', () => {
    const road = drive(street({ line: { s: [] } }));
    road.go(5);
    const drawn = [];
    const view = { matrix: new Float64Array([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), centre: [600, 0], hills: false, close: [0.75, 1.15], boost: { pixels: 2.7, most: 2.2 } };
    const model = (sort, ...values) => drawn.push(values);
    road.driving.draw({ ...view, pixels: 3 }, model);
    expect(drawn.length).toBeGreaterThan(5);
    for (const [, y, , scale, east, north] of drawn) {
      expect([y, east, north]).toEqual([expect.closeTo(1.5, 3), expect.closeTo(1, 6), expect.closeTo(0, 6)]);
      expect(scale).toBeLessThanOrEqual(1);
    }
    drawn.length = 0;
    road.driving.draw({ ...view, pixels: 0.5 }, model);
    expect(drawn).toEqual([]);
  });

  it('keeps the traffic of the city centre moving in the morning rush', () => {
    const road = drive(JSON.parse(readFileSync('public/data/city3d/traffic.json', 'utf8')), { near: [-300, -300, 300, 300] });
    road.go(120);
    const cars = road.cars();
    expect(cars.length).toBeGreaterThan(100);
    const waiting = cars.filter(({ v }) => v < 0.5).length / cars.length;
    expect(waiting).toBeGreaterThan(0.05);
    expect(waiting).toBeLessThan(0.45);
  });
});
