import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { readTile, tilesAround, stationsNear } from '../engines/roads';
import { simulate } from '../engines/simulation';
import { ReachToggle } from './ArrivalsPanel';
import { boxAround, cityEngines, cityShapes, cityShares, coveredAt, filesIn, readStreets } from './cityArrivals';
import ReachFigure from './ReachFigure';
import WhoComes from './WhoComes';

const read = (name) => JSON.parse(readFileSync(`public/data/engines/${name}.json`, 'utf8'));
const index = read('index');
const region = (id) => index.regions.find((item) => item.id === id);
const NOON = { hour: 12, day: 'weekday' };
const ANGEL = [-0.1058, 51.5322];
const streets = (id, name) => readStreets(read(`${id}/${name}`), name, index.tile);

it('covers the cities whose files say who comes, and leaves Glasgow to its own file', () => {
  expect(coveredAt(index, ANGEL).id).toBe('london');
  expect(coveredAt(index, [-3.19, 55.95]).id).toBe('edinburgh');
  expect(coveredAt(index, [-4.25, 55.86])).toBeNull();
  expect(coveredAt(index, [-2.24, 53.48])).toBeNull();
  expect(coveredAt(null, ANGEL)).toBeNull();
});

it('asks only for the files that are in view', () => {
  expect(filesIn(region('london'), index.tile, boxAround(ANGEL, 250))).toEqual(['-2_1288']);
  expect(filesIn(region('london'), index.tile, [-0.13, 51.51, -0.11, 51.53])).toEqual(['-3_1287', '-3_1288', '-2_1287', '-2_1288']);
});

it('says of each street what the simulation of a fire there says', () => {
  for (const [id, name] of [['london', '-2_1288'], ['edinburgh', '-54_1398'], ['aberdeen', '-36_1428'], ['dundee', '-50_1411']]) {
    const model = index.models[region(id).model];
    const found = streets(id, name);
    const some = found.filter((street, i) => i % Math.ceil(found.length / 12) === 0 && street.metres > 40 && street.line.length === 2);
    expect(some.length).toBeGreaterThan(1);
    for (const street of some) {
      const [[ax, ay], [bx, by]] = street.line;
      const place = [(ax + bx) / 2, (ay + by) / 2];
      const names = tilesAround(region(id), index.tile, [place, ...stationsNear(region(id), place).map(({ at }) => at)]);
      const roads = names.flatMap((tile) => readTile(read(`${id}/${tile}`), tile, index.tile));
      const { engines } = simulate({ index, region: region(id), roads, place, moment: NOON });
      const told = cityEngines(region(id), model, street, NOON);
      expect(Math.abs(told.first.usual - engines[0].arrives), `${id} ${street.name}`).toBeLessThan(8);
      expect(Math.abs(told.second.usual - engines[1].arrives), `${id} ${street.name}`).toBeLessThan(12);
    }
  }
}, 60_000);

it('colours every street, and from far away the main roads', () => {
  const { features } = cityShapes(streets('dundee', '-50_1411'), 'second');
  expect(features.length).toBeGreaterThan(300);
  expect(features.every(({ properties }) => properties.drive >= 0)).toBe(true);
  const far = streets('dundee', 'far');
  expect(far.length).toBeGreaterThan(300);
  for (const { line } of far) expect(coveredAt(index, line[0])?.id ?? 'dundee').toBe('dundee');
});

it('counts all the streets of the city for its share, and fewer for the second engine', () => {
  const [first, second] = ['first', 'second'].map((order) => cityShares(region('london'), index.bin_s, index.models.london, order, NOON));
  expect(first[0]).toBeLessThan(first[1]);
  expect(first[1]).toBeLessThanOrEqual(first[2]);
  expect(second[1]).toBeLessThan(first[1]);
  expect(first[1]).toBeGreaterThan(70);
});

it('tells who comes in London without the station changes of Glasgow', () => {
  const [street] = streets('london', '-2_1288');
  const arrivals = {
    on: true, plan: 'after', moment: NOON, status: 'ready', data: null,
    at: () => ({ stretch: street, now: cityEngines(region('london'), index.models.london, street, NOON), own: true }),
  };
  render(<WhoComes arrivals={arrivals} place={ANGEL} />);
  expect(screen.getByRole('heading')).toHaveTextContent(/^Who comes to a fire here$/);
  expect(screen.getByText('How sure is this?')).toBeInTheDocument();
  expect(screen.queryByText(/June 2026/)).toBeNull();
  expect(screen.getByText(/In an emergency call 999/)).toBeInTheDocument();
});

it('names the city beside its share and offers no choice of stations there', () => {
  const arrivals = { on: true, plan: 'now', order: 'first', moment: NOON, status: 'ready', shares: [20, 80, 95], city: region('london'), chooseOrder: vi.fn() };
  render(<ReachFigure arrivals={arrivals} nightMode={false} />);
  expect(screen.getByTestId('reach-figure')).toHaveTextContent("80% of London's streets");
  expect(screen.queryByRole('group', { name: 'Which stations' })).toBeNull();
});

it('says where the times are shown when the map is elsewhere', () => {
  const { rerender } = render(<ReachToggle arrivals={{ on: true, status: 'idle' }} shown={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('Shown in Glasgow, Edinburgh, Aberdeen, Dundee and London');
  rerender(<ReachToggle arrivals={{ on: true, status: 'ready' }} shown />);
  expect(screen.queryByRole('status')).toBeNull();
});
