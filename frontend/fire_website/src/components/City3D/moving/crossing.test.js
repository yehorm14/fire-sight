import { describe, expect, it } from 'vitest';
import { createCrossing, crossingsOf } from './crossing';
import { createDriving } from './drive';
import { place } from './place';
import { createFleet } from './tracks';

const flat = (value) => ({ weekday: Array(24).fill(value), weekend: Array(24).fill(value) });
const ORIGIN = [-4.2518, 55.8609];
const none = { van: 0, lorry: 0, bus: 0 };
/** A road of 1,200 m from south to north. */
const road = (flow) => createFleet('cars', {
  origin: ORIGIN, step: 0.5, run: Array(6).fill(''), hours: { street: flat(0.05), motorway: flat(0.05) }, cycle_s: 80, mix: { street: none, motorway: none },
  lines: [{ m: 0, p: [0, -1200, 0, 0, 1200, 0, 0, 1200, 0], r: [3, flow, 36, 150, 1, 0] }],
});
/** A path of 400 m that starts 200 m west of the road, and runs `north` metres north for each metre east. */
const path = (north = 0) => createFleet('people', {
  origin: ORIGIN, step: 0.5, km_h: 4.8, run: Array(5).fill(''), pavements: [[0, 0]], walking: flat(0.02), out: flat(0.5), shoppers: flat(0),
  lines: [{ p: [-400, -400 * north, 0, 400, 400 * north, 0, 400, 400 * north, 0], r: [3, 3000, 3000, 0, 0] }],
});
const NEAR = [-600, -600, 600, 600];
const VIEW = { matrix: new Float64Array([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), centre: [0, 0], near: NEAR, hills: false, pixels: 20, close: [0.75, 1.15], boost: { pixels: 0, most: 1 } };

function street(flow) {
  const [cars, people] = [road(flow), path()];
  const ratesOf = (fleet) => (name) => fleet.rates('weekday', 12, name);
  const [driving, crossing] = [createDriving(cars), createCrossing(people)];
  let time = 800;
  driving.look(NEAR, time, ratesOf(cars), true);
  return {
    people, crossing,
    go(seconds, each = () => {}) {
      for (let left = seconds; left > 0; left -= 0.1) {
        time += 0.1;
        driving.run(time, 0.1, ratesOf(cars));
        crossing.run({ time, seconds: 0.1, near: NEAR, rates: ratesOf(people), drivings: [driving], haste: 1 });
        each();
      }
    },
    hits(lag) {
      const [bodies, walkers] = [[], []];
      driving.draw(VIEW, (sort, x, y) => bodies.push([x, y]));
      place(people, { time, rates: ratesOf(people), view: VIEW, share: 1, tail: 12, lag }, { flow() {}, model: (sort, x, y) => walkers.push([x, y]) });
      return walkers.filter(([x, y]) => bodies.some(([east, north]) => Math.abs(x - east) < 0.9 && Math.abs(y - north) < 2)).length;
    },
  };
}

describe('people who cross a road', () => {
  it('finds where a path crosses a road, and none where the two run side by side', () => {
    const driving = createDriving(road(5000));
    const at = (north) => {
      const { tracks: [walk], frame } = path(north);
      return crossingsOf(walk, frame, [driving]);
    };
    const [{ from, to, roads }, ...more] = at(0);
    expect(more).toEqual([]);
    expect((from + to) / 2).toBeCloseTo(200 / (4.8 / 3.6), 0);
    expect((to - from) * (4.8 / 3.6)).toBeCloseTo(3 + 3.1 + 1.2, 0);
    expect(roads[0].s).toBeCloseTo(600, 0);
    expect(at(4)).toEqual([]);
  });

  it('has them wait for a gap, so that hardly anyone walks into a car', () => {
    const { people, crossing, go, hits } = street(14_000);
    let [waited, now, without] = [0, 0, 0];
    go(60);
    go(400, () => {
      now += hits(crossing.lag);
      without += hits();
      for (let i = 0; i < people.size; i += 1) waited += crossing.waits(i) ? 0.1 : 0;
    });
    expect(without).toBeGreaterThan(50);
    expect(now).toBeLessThan(without / 10);
    expect(waited).toBeGreaterThan(60);
  });

  it('leaves them on their timetable where nobody drives', () => {
    const { crossing, go } = street(0);
    go(120);
    expect(Math.max(...crossing.lag)).toBe(0);
  });

  it('lets nobody wait for ever at a road without gaps', () => {
    const { people, crossing, go } = street(30_000);
    const waits = new Float32Array(people.size);
    let longest = 0;
    go(500, () => {
      for (let i = 0; i < people.size; i += 1) {
        waits[i] = crossing.waits(i) ? waits[i] + 0.1 : 0;
        longest = Math.max(longest, waits[i]);
      }
    });
    expect(longest).toBeGreaterThan(5);
    expect(longest).toBeLessThan(90);
  });

  it('forgets who waited when nobody is close enough to be seen', () => {
    const { crossing, go } = street(14_000);
    go(200);
    expect(Math.max(...crossing.lag)).toBeGreaterThan(1);
    crossing.forget();
    expect(Math.max(...crossing.lag)).toBe(0);
  });

  it('has a driver stop for somebody who is in the road', () => {
    const fleet = road(3000);
    const driving = createDriving(fleet);
    const rates = (name) => fleet.rates('weekday', 12, name);
    driving.look(NEAR, 800, rates, true);
    const [track] = fleet.tracks;
    const first = driving.on(track).filter((car) => car.s < 700).reduce((a, b) => (b.s > a.s ? b : a));
    const at = first.s + 60;
    for (let step = 1; step <= 200; step += 1) {
      driving.mind(track, at);
      driving.run(800 + step * 0.1, 0.1, rates);
    }
    expect(first.v).toBeLessThan(0.5);
    expect(first.s).toBeLessThan(at);
    expect(first.minds).toBe(true);
    driving.run(820.1, 0.1, rates);
    expect(first.minds).toBe(false);
  });
});
