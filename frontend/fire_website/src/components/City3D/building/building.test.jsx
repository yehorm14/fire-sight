import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { areaM2, holds, insidePoint, metresToLine, widened } from '../shape';
import BlockCard from './BlockCard';
import { areaFires, averageBlock, comparison, floorsText, metresText, usesText } from './facts';
import { lookAt } from './look';
import { peopleCell, peopleInside } from './people';

const NO_ARRIVALS = { status: 'idle', at: () => null };
const OFF = { on: false };
const ukOf = (at, ownLevel = null) => ({ at, atStatus: at ? 'ready' : 'none', ownLevel, ahead: null });

const [LON, LAT] = [-4.25, 55.86];
const METRE = 1 / 111_195;
const place = (east, north) => [LON + (east * METRE) / Math.cos((LAT * Math.PI) / 180), LAT + north * METRE];
const ring = (west, south, east, north) => [[west, south], [east, south], [east, north], [west, north], [west, south]].map(([x, y]) => place(x, y));
/** 40 m by 20 m around a courtyard of 10 m by 10 m. */
const HOUSE = { type: 'Polygon', coordinates: [ring(0, 0, 40, 20), ring(10, 5, 20, 15)] };

const area = { area: 'S01', name: 'Calton', homes_score: 92, homes_expected: 2, homes_low: 0, homes_high: 5, buildings_score: 88, buildings_expected: 1, buildings_low: 0, buildings_high: 3 };
const accuracy = { homes: { what: 'home fires' }, buildings: { what: 'commercial building fires' } };
const at = { area, council: { code: 'S12', nation: 'scotland', name: 'Glasgow City', homes_expected: 100 }, nation: { rests_on: 'its own fires', accuracy }, year: '2026/27' };
const counts = { S01: [1600, 800], S02: [198_400, 99_200] };
const look = { at: place(20, 10), area: 640, street: 'High Street', uses: { food: 2, shop: 1 }, streets: true };
const block = { uid: 'NS56NE_1', ward_id: 'S13', height: 32.8, highest: 82.4 };
const serve = (files) => vi.stubGlobal('fetch', vi.fn(async (url) => new Response(JSON.stringify(files[url] ?? null), { status: files[url] ? 200 : 404 })));
const FILES = { '/data/city3d/residents.json': { NS56NE_1: [35, 55] }, '/data/uk-risk/counts-1/scotland/S12.json': counts };
afterEach(() => vi.unstubAllGlobals());

it('measures a shape without its courtyard, and draws its walls further out', () => {
  expect(areaM2(HOUSE)).toBeCloseTo(700, 0);
  expect([holds(HOUSE, place(5, 5)), holds(HOUSE, place(15, 10)), holds(HOUSE, place(50, 5))]).toEqual([true, false, false]);
  expect(areaM2(widened(HOUSE, 1))).toBeCloseTo(42 * 22 - 8 * 8, 0);
  const reversed = { ...HOUSE, coordinates: HOUSE.coordinates.map((line) => [...line].reverse()) };
  expect(areaM2(widened(reversed, 1))).toBeCloseTo(42 * 22 - 8 * 8, 0);
});

it('measures the way to a line, past its corners too', () => {
  const line = [[-1, 54], [-1, 54.01], [-0.9, 54.01]];
  expect(metresToLine([-1.001, 54.005], line)).toBeCloseTo(0.001 * 111195 * Math.cos(54.005 * Math.PI / 180), 1);
  expect(metresToLine([-1, 53.99], line)).toBeCloseTo(1112, 0);
  expect(metresToLine([-0.95, 54.01], line)).toBeCloseTo(0, 5);
});

it('finds a point inside a shape, also where its middle lies outside', () => {
  expect(insidePoint({ type: 'Polygon', coordinates: [ring(0, 0, 40, 20)] })).toEqual([expect.closeTo(place(20, 0)[0], 7), expect.closeTo(place(0, 10)[1], 7)]);
  expect(holds(HOUSE, insidePoint(HOUSE))).toBe(true);
  const horseshoe = { type: 'Polygon', coordinates: [[[0, 0], [100, 0], [100, 100], [70, 100], [70, 20], [30, 20], [30, 100], [0, 100], [0, 0]].map(([x, y]) => place(x, y))] };
  expect(holds(horseshoe, insidePoint(horseshoe))).toBe(true);
  const islands = { type: 'MultiPolygon', coordinates: [[ring(0, 0, 10, 10)], [ring(50, 50, 90, 90)]] };
  expect(holds(islands, insidePoint(islands))).toBe(true);
});

it('reads the street, what is inside and the size off the tiles of the map', () => {
  const street = (name, north, kind = 'minor') => ({ properties: { name, class: kind }, geometry: { type: 'LineString', coordinates: [place(-500, north), place(500, north)] } });
  const shop = (name, kind, east, north) => ({ properties: { name, class: kind }, geometry: { type: 'Point', coordinates: place(east, north) } });
  const tiles = {
    transportation_name: [street('Far Road', 60), street('High Street', -12), street('Railway', -2, 'rail'),
      { properties: { name: 'Junction 19', class: 'motorway_junction' }, geometry: { type: 'Point', coordinates: place(20, 0) } }],
    poi: [shop('A', 'cafe', 5, 5), shop('A', 'cafe', 5, 5), shop('B', 'bar', 30, 10), shop('In the courtyard', 'shop', 15, 10), shop('Stop', 'bus', 5, 6)],
  };
  const map = { getSource: () => ({}), querySourceFeatures: (_, { sourceLayer }) => tiles[sourceLayer] };
  expect(lookAt(map, HOUSE, { whole: true })).toMatchObject({ area: 700, street: 'High Street', uses: { food: 1, pub: 1 }, streets: true });
  const wide = { type: 'Polygon', coordinates: [ring(0, 0, 3000, 20)] };
  expect(lookAt({ getSource: () => undefined }, wide, { whole: false })).toMatchObject({ area: null, street: null, uses: {}, streets: false });
});

it('puts numbers in plain words', () => {
  expect([3, 6, 15, 33].map(floorsText)).toEqual(['about 1 floor', 'about 2 floors', 'about 4 or 5 floors', 'about 9 to 11 floors']);
  expect([2.31, 1.3, 1, 0.5, 12].map(comparison)).toEqual([
    '2.3 times the average for', '30% above the average for', 'close to the average for', '50% below the average for', '12 times the average for']);
  expect(usesText({ shop: 1, food: 2, sleep: 1 })).toBe('1\u00a0place to stay, 2\u00a0places to eat and 1\u00a0shop');
  expect(usesText({})).toBe('');
  expect([18.4, 18, 32.8].map(metresText)).toEqual(['18.4 m', '18 m', '33 m']);
});

it('gives an average for blocks of ten homes or more, and nothing for fewer', () => {
  const fires = areaFires(area, at.council, counts);
  expect(fires).toMatchObject({ perThousand: 2.5, comparison: '2.5 times the average for', peoplePerHome: 2 });
  expect(averageBlock([35, 55], fires)).toEqual({ homes: 25, years: 20 });
  expect(averageBlock([5, 25], fires)).toBeNull();
  expect(averageBlock(null, fires)).toBeNull();
  expect(areaFires(area, at.council, {})).toBeNull();
});

it('tells what a block is, who may live there and what fires its area has', async () => {
  serve(FILES);
  render(<BlockCard block={block} look={look} uk={ukOf(at)} sites={null} water={OFF} essentials={OFF} arrivals={NO_ARRIVALS} onClose={() => {}} />);
  const card = screen.getByRole('region', { name: 'Building near High Street' });
  expect(await screen.findByText(/About 35 to 55/)).toHaveTextContent('Not a count of who is inside now.');
  expect(card).toHaveTextContent('33 m, about 9 to 11 floorsOver 18 m');
  expect(card).toHaveTextContent('2 places to eat and 1 shop');
  expect(card).toHaveTextContent('Building in Calton, Glasgow City');
  expect(card).toHaveTextContent('2.5 home fires a year for every 1,000 homes, 2.5 times the average for Glasgow City.');
  expect(card).toHaveTextContent('An average block of this size in this area has a home fire about once in 20 years.');
  expect(card).toHaveTextContent('Scotland\'s numbers rest on its own fires. They do not say that a building will burn.');
});

it("says what a London building's level means, and what no level means", () => {
  serve(FILES);
  const manifest = { levels: { 2: { name: 'high', one_in_this_many_has_a_fire_in_a_year: 45 } } };
  const show = (level) => <BlockCard block={{ height: 20 }} look={look} uk={ukOf(null, { level, manifest })} sites={null} water={OFF} essentials={OFF} arrivals={NO_ARRIVALS} onClose={() => {}} />;
  const { rerender } = render(show(2));
  const card = screen.getByRole('region', { name: 'Building near High Street' });
  expect(card).toHaveTextContent('Risk level, if it is not a homeHigh. In the years tested, about 1 in 45 buildings at this level had a fire in a year.');
  rerender(show(0));
  expect(card).toHaveTextContent("None. It is not among the 5% of London's buildings with a raised level.");
});

it('leaves out what is not known, and says so in one line', async () => {
  serve(FILES);
  const { rerender } = render(<BlockCard block={{ ...block, uid: 'other' }} look={look} uk={ukOf(at)} sites={null} water={OFF} essentials={OFF} arrivals={NO_ARRIVALS} onClose={() => {}} />);
  expect(await screen.findByText('Not known: how many people live here.')).toBeInTheDocument();
  expect(screen.queryByText('People living here')).toBeNull();
  expect(screen.queryByText(/An average block/)).toBeNull();
  rerender(<BlockCard block={{ height: null }} look={{ ...look, street: null, uses: {} }} uk={ukOf(null)} sites={null} water={OFF} essentials={OFF} arrivals={NO_ARRIVALS} onClose={() => {}} />);
  expect(screen.getByRole('region', { name: 'Building' })).toHaveTextContent('Not known: its height.');
  expect(screen.queryByText('Height')).toBeNull();
});

it('finds the people of a building in England or Wales by the ground it stands on', () => {
  const { cell, to } = peopleCell(place(20, 10));
  const entry = (at, low, high) => [...to(at), low, high];
  const file = [...entry(place(30, 15), 25, 60), ...entry(place(15, 10), 10, 20), ...entry(place(60, 10), 5, 15)];
  expect(cell).toMatch(/^\d+-\d+$/);
  expect(peopleInside(file, HOUSE, cell)).toEqual([25, 60]);
  expect(peopleInside([...file, ...entry(place(5, 5), 10, 25)], HOUSE, cell)).toEqual([35, 85]);
  expect(peopleInside(entry(place(60, 10), 5, 15), HOUSE, cell)).toBeNull();
});

it('shows the people of a building in England or Wales, from the 2021 census', async () => {
  const england = { ...at, council: { ...at.council, code: 'E08', nation: 'england' } };
  const { cell, to } = peopleCell(look.at);
  const index = { zoom: 11, cells: [cell] };
  const files = { '/data/residents/index.json': index, [`/data/residents/cells/${cell}.json`]: [...to(place(30, 15)), 25, 60], '/data/uk-risk/counts-1/england/E08.json': counts };
  serve(files);
  const show = (extra) => <BlockCard block={{ height: 20 }} look={{ ...look, geometry: HOUSE }} uk={ukOf(england)} sites={null} water={OFF} essentials={OFF} arrivals={NO_ARRIVALS} onClose={() => {}} {...extra} />;
  const { unmount } = render(show());
  expect(await screen.findByText(/About 25 to 60/)).toHaveTextContent('Estimate from the 2021 census. Not a count of who is inside now.');
  expect(screen.getByText(/An average block of this size/)).toBeInTheDocument();
  unmount();
  render(show({ uk: ukOf(at) }));
  expect(screen.queryByText('People living here')).toBeNull();
});

it('names the nearest fire station only where it is not known who comes', () => {
  serve(FILES);
  const sites = { data: { features: [{ properties: { kind: 'fire', name: 'Calton Fire Station' }, geometry: { type: 'Point', coordinates: place(900, 0) } }] } };
  const engine = (station) => ({ station, usual: 360, low: 300, high: 480 });
  const known = { status: 'ready', moment: { hour: 17, day: 'weekday' }, at: () => ({ now: { first: engine('Salford'), second: engine('Agecroft') }, basis: 'england' }) };
  const card = (arrivals) => <BlockCard block={block} look={look} uk={ukOf(null)} sites={sites} water={OFF} essentials={OFF} arrivals={arrivals} onClose={() => {}} />;
  const { rerender } = render(card(NO_ARRIVALS));
  expect(screen.getByText(/The nearest fire station/)).toBeInTheDocument();
  expect(screen.getByText(/Calton Fire Station/)).toBeInTheDocument();
  rerender(card(known));
  expect(screen.queryByText(/The nearest fire station/)).toBeNull();
  expect(screen.getByText(/Salford, about 6 minutes/)).toBeInTheDocument();
});
