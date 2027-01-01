import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { placeOf, readArrivals, whoComes } from '../arrivals/arrivals';
import { CITIES, outlineOf } from '../cities';
import { metresBetween } from '../shape';
import { createClock } from './clock';
import EnginesCard from './EnginesCard';
import { parseFire, formatFire } from './fire';
import { partOf, readTile, regionAt, stationsNear, streetNear, tilesAround, waysTo } from './roads';
import { clock as timeText, engineAt, simulate } from './simulation';

const read = (path) => JSON.parse(readFileSync(`public/data/${path}`, 'utf8'));
const index = read('engines/index.json');
const region = (id) => index.regions.find((item) => item.id === id);
const files = new Map();
const tile = (id, name) => {
  const path = `engines/${id}/${name}.json`;
  if (!files.has(path)) files.set(path, readTile(read(path), name, index.tile));
  return files.get(path);
};
function fireAt(id, place, moment) {
  const around = tilesAround(region(id), index.tile, [place, ...stationsNear(region(id), place).map(({ at }) => at)]);
  return simulate({ index, region: region(id), roads: around.flatMap((name) => tile(id, name)), place, moment });
}
const GEORGE_SQUARE = [-4.2508, 55.8606];
const FIVE_PM = { hour: 17, day: 'weekday' };

/** A square of streets, 0.01 degrees a side: a slow way along the south and a longer one round the north. */
const corner = (x, y) => [-4 + x * 0.01, 56 + y * 0.01];
const street = (name, from, to, kind, both = true) => {
  const line = [corner(...from), corner(...to)];
  return { name, kind, both, line, metres: metresBetween(...line), from: from.join(), to: to.join() };
};
const TOWN = [
  street('South Lane', [0, 0], [1, 0], 7), street('West Road', [0, 0], [0, 1], 1), street('North Road', [0, 1], [1, 1], 1),
  street('East Road', [1, 1], [1, 0], 1), street('Last Street', [1, 0], [2, 0], 5, false),
];
const SPEEDS = [100, 65, 60, 55, 55, 44, 40, 5];
const names = (way) => way.parts.map(({ road }) => road.name);

it('takes the quickest way and not the shortest, and never against a one-way street', () => {
  const from = waysTo(TOWN, streetNear(TOWN, corner(1.5, 0)), SPEEDS);
  expect(names(from(streetNear(TOWN, corner(0, 0.1))))).toEqual(['West Road', 'North Road', 'East Road', 'Last Street']);
  expect(from(streetNear(TOWN, corner(1.9, 0)))).toBeNull();
  const near = waysTo(TOWN, streetNear(TOWN, corner(0.2, 0)), SPEEDS)(streetNear(TOWN, corner(0, 0.1)));
  expect(names(near)).toEqual(['West Road', 'South Lane']);
});

it('gives a part of a line in the direction it is driven', () => {
  const [west, east] = [partOf(TOWN[0], 0.25, 0.75), partOf(TOWN[0], 0.75, 0.25)];
  expect(west[0][0]).toBeCloseTo(-3.9975, 6);
  expect(west.at(-1)[0]).toBeCloseTo(-3.9925, 6);
  expect(east).toEqual([...west].reverse());
});

it('finds no street far out at sea, and no city there', () => {
  expect(streetNear(TOWN, corner(5, 5))).toBeNull();
  expect(regionAt(index, [-10, 50])).toBeNull();
  expect(regionAt(index, GEORGE_SQUARE).id).toBe('glasgow');
  expect(regionAt(index, [-0.1276, 51.5072]).id).toBe('london');
});

it('comes when the arrival times on the same map say, from the same station', () => {
  const city = readArrivals(read('city3d/arrivals.json'));
  const places = Array.from({ length: 24 }, (_, i) => city.stretches[Math.floor(((i + 0.5) / 24) * city.stretches.length)]);
  const apart = places.flatMap((stretch, i) => {
    const moment = { hour: i, day: i % 2 ? 'weekday' : 'weekend' };
    const { engines } = fireAt('glasgow', placeOf(stretch), moment);
    const { now } = whoComes(city, stretch, moment);
    return engines.map(({ order, arrives }) => Math.abs(arrives - now[order].usual));
  }).sort((a, b) => a - b);
  expect(apart[24]).toBeLessThan(6);
  expect(apart.at(-1)).toBeLessThan(60);
});

it('leaves after the call, drives all the way and stands at the fire', () => {
  const result = fireAt('glasgow', GEORGE_SQUARE, FIVE_PM);
  const [first, second] = result.engines;
  expect([first.station, second.station]).toEqual(['Calton', 'Calton']);
  expect(result.street).toBe('George Square');
  expect(first.leaves).toBeGreaterThan(result.sent);
  expect(second.arrives).toBeGreaterThan(first.arrives);
  expect(['called', 'crew', 'driving', 'there']).toEqual([10, result.sent + 5, first.leaves + 20, first.arrives].map((time) => engineAt(result, first, time).state));
  expect(metresBetween(engineAt(result, first, first.arrives).place, GEORGE_SQUARE)).toBeLessThan(120);
  let last = Infinity;
  for (let time = first.leaves; time < first.arrives; time += 1) {
    const { left, kmh, place } = engineAt(result, first, time);
    const next = engineAt(result, first, time + 1);
    expect(left).toBeLessThanOrEqual(last);
    expect(kmh).toBeLessThan(110);
    expect(Math.abs(next.kmh - kmh)).toBeLessThan(next.state === 'there' || time === first.leaves ? 12 : 9);
    expect(metresBetween(place, next.place)).toBeLessThan(31);
    last = left;
  }
});

it('drives slower in the evening rush than in the small hours, and sets off sooner', () => {
  for (const id of ['glasgow', 'edinburgh', 'aberdeen', 'dundee', 'london']) {
    const [lon, lat] = { glasgow: GEORGE_SQUARE, edinburgh: [-3.19, 55.95], aberdeen: [-2.1, 57.15], dundee: [-2.97, 56.46], london: [0.05, 51.37] }[id];
    const [night, rush] = [3, 17].map((hour) => fireAt(id, [lon, lat], { hour, day: 'weekday' }).engines[0]);
    expect(rush.leaves).toBeLessThan(night.leaves);
    expect(rush.arrives - rush.leaves).toBeGreaterThanOrEqual(night.arrives - night.leaves);
  }
});

it('keeps a fire in the address', () => {
  expect(parseFire(formatFire(GEORGE_SQUARE))).toEqual(GEORGE_SQUARE);
  for (const wrong of [null, '', '55', '55,', 'a,b', '99,4', '55,-4,1']) expect(parseFire(wrong)).toBeNull();
});

it('runs a clock faster than real, stops it at the end and starts it again', () => {
  let next = null;
  let now = 0;
  const clock = createClock(60, { rate: 15, playing: true, wait: (callback) => { next = callback; } });
  const run = (pictures) => {
    for (let i = 0; i < pictures && next; i += 1) {
      const callback = next;
      next = null;
      now += 100;
      callback(now);
    }
  };
  run(11);
  expect(clock.time()).toBeCloseTo(15, 5);
  clock.pause();
  run(5);
  expect(clock.time()).toBeCloseTo(15, 5);
  clock.setRate(60);
  clock.play();
  run(50);
  expect([clock.time(), clock.playing()]).toEqual([60, false]);
  clock.play();
  expect(clock.time()).toBe(0);
  expect([timeText(0), timeText(65.4), timeText(600)]).toEqual(['0:00', '1:05', '10:00']);
});

const HOURS = { ...FIVE_PM, playing: false, reducedMotion: false, select: () => {}, selectDay: () => {}, togglePlay: () => {} };
function show(changes, more = {}) {
  const handlers = Object.fromEntries(['onFollow', 'onBegin', 'onMiddle', 'onFly'].map((name) => [name, vi.fn()]));
  const engines = { status: 'idle', placing: false, place: null, result: null, regions: index.regions, close: vi.fn(), cancel: vi.fn(), still: false, ...changes };
  render(<EnginesCard engines={engines} hours={HOURS} showHours follow={false} model={index.models.scotland} {...handlers} {...more} />);
  return { engines, ...handlers };
}

it('asks where the fire is, and offers the middle of the map for those who do not press it', () => {
  const { onMiddle, onFly } = show({ placing: true });
  fireEvent.click(screen.getByRole('button', { name: 'In the middle of the map' }));
  expect(onMiddle).toHaveBeenCalled();
  const list = screen.getByRole('combobox', { name: 'City' });
  const names = [...list.options].slice(1).map(({ value }) => value);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  expect(CITIES.map(({ name }) => name).filter((name) => !names.includes(name))).toEqual(['Belfast']);
  fireEvent.change(list, { target: { value: 'London' } });
  expect(onFly).toHaveBeenCalledWith(region('london'));
  fireEvent.change(list, { target: { value: 'Bradford' } });
  expect(outlineOf(onFly.mock.lastCall[0])[0][0]).toEqual(CITIES.find(({ id }) => id === 'bradford').box.slice(0, 2));
});

it.each([[true, false], [false, true]])('lists the cities openly only where the simulation does not reach (reached: %s)', (reached, open) => {
  show({ placing: true }, { reached });
  expect(screen.getByText(/It works in \d+ cities/).closest('details').open).toBe(open);
});

it('tells what each engine does as time goes by, with a range and a caution', () => {
  const result = fireAt('glasgow', GEORGE_SQUARE, FIVE_PM);
  const clock = createClock(result.ends + 15, { wait: () => {} });
  show({ status: 'ready', place: GEORGE_SQUARE, result, clock, region: region('glasgow') });
  expect(screen.getByRole('heading', { name: 'Fire on George Square' })).toBeInTheDocument();
  expect(screen.getAllByText('The 999 call is being taken')).toHaveLength(2);
  act(() => clock.seek(result.engines[0].leaves + 40));
  expect(screen.getByText(/km\/h on/)).toBeInTheDocument();
  expect(screen.getAllByText(/Usually \d+ to \d+ minutes from the call/)).toHaveLength(2);
  act(() => clock.seek(result.ends + 5));
  expect(screen.getAllByText('At the fire')).toHaveLength(2);
  expect(screen.getByText(/In an emergency call 999/)).toBeInTheDocument();
  expect(screen.getByText(/first engine is here soonest at/)).toBeInTheDocument();
});

it('sends one engine, and says why, where the numbers of engines are not published', () => {
  const place = [-1.4757, 52.9225];
  const result = fireAt('derby', place, FIVE_PM);
  expect(result.engines.map(({ order }) => order)).toEqual(['first']);
  const clock = createClock(result.ends + 15, { wait: () => {} });
  show({ status: 'ready', place, result, clock, region: region('derby') });
  expect(screen.getByText(/does not publish how many engines each station has/)).toBeInTheDocument();
  expect(screen.getByText(/never checked against real times here/)).toBeInTheDocument();
});

it('steps from event to event for readers who want less motion', () => {
  const result = fireAt('glasgow', GEORGE_SQUARE, FIVE_PM);
  const clock = createClock(result.ends + 15, { wait: () => {} });
  show({ status: 'ready', place: GEORGE_SQUARE, result, clock, region: region('glasgow'), still: true });
  fireEvent.click(screen.getByRole('button', { name: 'Next event' }));
  expect(clock.time()).toBe(result.sent);
  fireEvent.click(screen.getByRole('button', { name: 'Next event' }));
  expect(clock.time()).toBeCloseTo(result.engines[0].leaves, 5);
  expect(screen.getByText(/^Sets off on \w/)).toBeInTheDocument();
  expect(screen.queryByText(/^0 km\/h/)).toBeNull();
  expect(screen.queryByRole('group', { name: 'Speed of the simulation' })).toBeNull();
});

it('says so where it does not reach', () => {
  show({ status: 'outside', place: [-2.24, 53.48] });
  expect(screen.getByText(/does not reach this place yet/)).toBeInTheDocument();
});
