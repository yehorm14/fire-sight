import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { cityStyle } from '../cityStyle';
import { StreetSearch } from './ArrivalsPanel';
import {
  LIMITS, changeText, driveWithin, findStreets, minutesText, nearestStretch, placeOf, reachShapes, readArrivals, shareWithin, streetsNamed, stretchesOf, timesFor, whoComes,
} from './arrivals';
import { arrivalsLayer } from './arrivalsLayer';
import ReachFigure from './ReachFigure';
import RiskyHours from './RiskyHours';
import { hourFacts } from './riskyHours';
import WhoComes from './WhoComes';

const read = (name) => JSON.parse(readFileSync(`public/data/city3d/${name}.json`, 'utf8'));
const each = (value) => Array(48).fill(value);
const full = (engines) => ({ engines, crew: 'full-time' });
/** Three stations and two streets: North loses its engine, West's crew works by day after the changes. */
const FILE = {
  model: {
    call_s: 60, on_call_s: 240, unit_s: 4, lost_s: 40, leave_s: each(60).with(3, 100), slower: each(1).with(17, 1.5),
    lines: { first: { 0.1: [0, 0.8], 0.5: [0, 1], 0.9: [60, 1.2] }, second: { 0.1: [0, 0.8], 0.5: [20, 1], 0.9: [90, 1.2] } },
  },
  stations: [
    { name: 'North', at: [-4.25, 55.87], now: full(1), after: full(0), change: 'closes' },
    { name: 'South', at: [-4.25, 55.85], now: full(2), after: full(2) },
    { name: 'West', at: [-4.3, 55.86], now: full(1), after: { engines: 1, crew: 'on-call', day: 'full-time' }, change: 'has a crew by day' },
  ],
  names: ['Church Street', 'Mill Road'], sets: [[0, 1, 2], [1, 2]], name: [1, 2, 0], set: [0, 1, 1], times: [20, 50, 60, 80, 30, 100, 110],
  sizes: [2, 3, 2], points: [-425000, 5587000, 100, 0, -4900, -1000, 100, 0, 100, 0, 4600, -1000, 0, 100],
};
const arrivals = readArrivals(FILE);
const NOON = { hour: 12, day: 'weekday' };
const NIGHT = { hour: 3, day: 'weekday' };
const [church, mill] = arrivals.stretches;

it('reads the columns of the file back into streets', () => {
  expect(church).toMatchObject({ name: 'Church Street', line: [[-4.25, 55.87], [-4.249, 55.87]], drives: [[0, 80], [1, 200], [2, 240]] });
  expect(mill.line).toHaveLength(3);
  expect(arrivals.stretches[2].name).toBeNull();
  expect(church.metres).toBeCloseTo(62.4, 0);
});

it('sends the two soonest engines, two from one station where it has two', () => {
  const { now, after, changes } = whoComes(arrivals, church, NOON);
  expect([now.first.station, now.second.station]).toEqual(['North', 'South']);
  expect([after.first.station, after.second.station]).toEqual(['South', 'South']);
  expect(now.first.usual).toBe(60 + 60 + 40 + 80);
  expect(changes).toEqual({ first: 120, second: 0 });
});

it('gives an on-call crew longer, and only outside its hours', () => {
  expect(whoComes(arrivals, mill, NOON).after.first).toMatchObject({ station: 'West', usual: 280 });
  expect(whoComes(arrivals, mill, NIGHT).now.first.station).toBe('West');
  expect(whoComes(arrivals, mill, NIGHT).after.first.station).toBe('South');
  expect(whoComes(arrivals, mill, { hour: 12, day: 'weekend' }).after.first.station).toBe('South');
});

it('takes longer when crews sleep and when roads are full, and turns a time back into a drive', () => {
  const { model } = arrivals;
  const usual = (hour) => timesFor(model, 'first', { hour, day: 'weekday' }, 100).usual;
  expect([usual(12), usual(3), usual(17)]).toEqual([260, 300, 330]);
  for (const minutes of LIMITS) {
    expect(timesFor(model, 'second', NIGHT, driveWithin(model, 'second', NIGHT, minutes)).usual).toBeCloseTo(minutes * 60);
  }
});

it('says how much of the streets is in reach, by length', () => {
  const shapes = reachShapes(arrivals, 'now', 'first', false);
  expect(shapes.features.map(({ properties }) => properties.drive)).toEqual([80, 120, 400]);
  const [five, , ten] = shareWithin(shapes, arrivals.model, 'first', NOON);
  expect(five).toBeLessThan(100);
  expect(ten).toBe(100);
});

it('finds a street by place and by name, and nothing far from the city', () => {
  expect(nearestStretch(arrivals, [-4.2495, 55.8705])).toBe(church);
  expect(nearestStretch(arrivals, [-3.19, 55.95])).toBeNull();
  expect(findStreets(arrivals, 'mi')).toEqual([]);
  expect(findStreets(arrivals, 'ROAD')).toEqual(['Mill Road']);
  expect(stretchesOf(arrivals, 'Church Street')).toEqual([church]);
});

it('keeps two streets of one name apart and joins the parts of one', () => {
  const at = (id, lat) => ({ id, name: 'Church Street', line: [[-4.25, lat], [-4.249, lat]] });
  const parts = { stretches: [at(0, 55.86), at(1, 55.868), at(2, 55.864), at(3, 55.9)] };
  expect(stretchesOf(parts, 'Church Street')).toHaveLength(2);
});

it('words times no finer than the model knows them', () => {
  expect([20, 95, 340].map(minutesText)).toEqual(['1 minute', '2 minutes', '6 minutes']);
  expect([0, 63, -48, 150].map(changeText)).toEqual(['about the same', 'about 65 seconds later', 'about 50 seconds sooner', 'about 2.5 minutes later']);
});

const shown = (moment = NOON) => ({ status: 'ready', data: arrivals, moment, retry: vi.fn(), at: (place) => {
  const stretch = nearestStretch(arrivals, place);
  return stretch && { stretch, ...whoComes(arrivals, stretch, moment) };
} });

it('tells who comes, what the changes do and that nothing is promised', () => {
  render(<WhoComes arrivals={shown()} place={church.line[0]} />);
  expect(screen.getByText(/^North, about 4 minutes/)).toBeInTheDocument();
  expect(screen.getByText(/about 2 minutes later/).closest('li')).toHaveTextContent('First engine from South');
  expect(screen.getByText('North closes.')).toBeInTheDocument();
  expect(screen.getByText(/An engine may be out/)).toBeInTheDocument();
  expect(screen.getByText(/In an emergency call 999/)).toBeInTheDocument();
});

it('leads with the plan that colours the streets', () => {
  const { rerender } = render(<WhoComes arrivals={{ ...shown(), on: true, plan: 'after' }} place={church.line[0]} />);
  expect(screen.getByRole('heading')).toHaveTextContent('Who comes to a fire here, after the changes');
  expect(screen.getAllByText(/^South, about 6 minutes/)).toHaveLength(2);
  expect(screen.queryByText(/^North, about/)).toBeNull();
  rerender(<WhoComes arrivals={{ ...shown(), on: false, plan: 'after' }} place={church.line[0]} />);
  expect(screen.getByText(/^North, about 4 minutes/)).toBeInTheDocument();
});

it('says nothing about a place the file does not reach', () => {
  const { container } = render(<WhoComes arrivals={shown()} place={[-3.19, 55.95]} />);
  expect(container).toBeEmptyDOMElement();
});

it('lists the streets that match what is typed, with their ward', () => {
  const onShow = vi.fn();
  const streets = { status: 'ready', where: 'Glasgow', find: (typed) => streetsNamed(arrivals, typed) };
  render(<StreetSearch streets={streets} areaNameAt={() => 'Calton'} onOpen={() => {}} onShow={onShow} />);
  fireEvent.change(screen.getByRole('searchbox', { hidden: true }), { target: { value: 'church' } });
  const item = screen.getByRole('listitem', { hidden: true });
  expect(item).toHaveTextContent('Church StreetCalton');
  fireEvent.click(within(item).getByRole('button', { hidden: true }));
  expect(onShow).toHaveBeenCalledWith({ name: 'Church Street', at: placeOf(church) });
});

it('shows the share in reach and changes engine and plan', () => {
  const [choosePlan, chooseOrder] = [vi.fn(), vi.fn()];
  render(<ReachFigure arrivals={{ ...shown(), shares: [40, 83, 97], plan: 'now', order: 'first', choosePlan, chooseOrder }} nightMode={false} />);
  expect(screen.getByTestId('reach-figure')).toHaveTextContent('83% of streets usually see the first engine within 8 minutes of a 999 call at 12:00 on a weekday');
  fireEvent.click(screen.getByRole('button', { name: 'Second engine' }));
  fireEvent.click(screen.getByRole('button', { name: 'After the changes' }));
  expect([chooseOrder.mock.calls, choosePlan.mock.calls]).toEqual([[['second']], [['after']]]);
});

it('draws nothing while off, and steps up at the limits while on', () => {
  expect(arrivalsLayer.sources({ reach: null })).toEqual({});
  expect(arrivalsLayer.layers({ reach: null })).toEqual({});
  const [line] = arrivalsLayer.layers({ reach: { shapes: 'uk-risk://reach/1', limits: [100, 200, 300] } }).overStreets;
  expect(line.paint['line-color'].filter(Number.isFinite)).toEqual([100, 200, 300]);
});

it('says the minutes of a street in words once there are letters, in the bands of the key', () => {
  const reach = { shapes: 'uk-risk://reach/1', limits: [100, 200, 300] };
  expect(arrivalsLayer.layers({ reach, hasStreets: false }).labels).toEqual([]);
  const [words] = arrivalsLayer.layers({ reach, hasStreets: true }).labels;
  expect(words.layout['text-field']).toEqual(['step', ['get', 'drive'], '0–5 min', 100, '5–8 min', 200, '8–10 min', 300, '10+ min']);
});

it('makes the wards pale while the streets carry the colours', () => {
  const state = { nightMode: false, wards: { features: [] }, year: { year: '2025/2026' }, wardId: 'S13002975' };
  const wards = (reach) => cityStyle({ ...state, reach }, null).layers.find(({ id }) => id === 'ward-observed').paint['fill-opacity'];
  expect(wards(null)).not.toBe(0);
  expect(wards({ shapes: 'uk-risk://reach/1', limits: [1, 2, 3] })).toBe(0);
});

it('reads the committed file: every street has two engines in every plan', () => {
  const city = readArrivals(read('arrivals'));
  expect(city.stretches.length).toBeGreaterThan(20_000);
  for (const [plan, dayShift] of [['now', false], ['after', true], ['after', false]]) {
    const { features } = reachShapes(city, plan, 'second', dayShift);
    expect(features.every(({ properties }) => Number.isFinite(properties.drive))).toBe(true);
  }
  expect(nearestStretch(city, [-4.2521, 55.8611]).name).toBeTruthy();
});

it('finds the busiest hours and the deadly night in the committed counts', () => {
  const facts = hourFacts(read('hours'));
  expect(facts).toMatchObject({ busiest: [16, 20], busiestShare: 29, nightFires: 18, nightDeaths: 35 });
  expect(facts.nightTimes).toBeCloseTo(2.5, 1);
});

it('asks for the hours once opened, and says what the shared hour holds', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(read('hours'))));
  render(<RiskyHours hours={{ hour: 5, select: vi.fn() }} />);
  expect(fetched).not.toHaveBeenCalled();
  const details = screen.getByText('The riskiest hours').closest('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect((await screen.findByText(/1,288 fires and 28 deaths/))).toHaveTextContent('21.7 deaths in every 1,000 fires (likely 14.4 to 31.4)');
  fetched.mockRestore();
});

it('has hours of its own for England, and none for nations that publish none', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(read(url.split('/').at(-1).replace('.json', '')))));
  const hours = { hour: 5, select: vi.fn() };
  const { rerender } = render(<RiskyHours hours={hours} nation="wales" />);
  expect(screen.queryByText('The riskiest hours')).not.toBeInTheDocument();
  rerender(<RiskyHours hours={hours} nation="england" />);
  const details = screen.getByText('The riskiest hours').closest('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(await screen.findByText(/All of England, 2010-11 to 2025-26/)).toHaveTextContent('accidental');
  expect(fetched.mock.calls.map(([url]) => url)).toEqual(['/data/city3d/hours-england.json']);
  rerender(<RiskyHours hours={hours} nation="scotland" />);
  expect(await screen.findByText(/All of Scotland/)).toBeInTheDocument();
  fetched.mockRestore();
});
