import { readFileSync } from 'node:fs';
import { render, renderHook, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CITIES, outlineOf } from '../cities';
import { atNight, onDuty, readTile, tilesAround, stationsNear } from '../engines/roads';
import { simulate } from '../engines/simulation';
import { metresBetween } from '../shape';
import { driveWithin, nearestStretch, timesFor } from './arrivals';
import { ReachToggle, StreetSearch } from './ArrivalsPanel';
import { basisOf, boxAround, cityEngines, cityShapes, cityShares, coveredAt, filesIn, namedNear, readNames, readStreets, unpublishedAt } from './cityArrivals';
import ReachFigure, { ReachMissing } from './ReachFigure';
import { useCityArrivals } from './useCityArrivals';
import { useStreetNames } from './useStreetNames';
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
  expect(['birmingham', 'bristol', 'liverpool', 'manchester', 'newcastle', 'nottingham', 'sheffield'].map((id) => coveredAt(index, CITIES.find((city) => city.id === id).centre)?.id))
    .toEqual(['birmingham', 'bristol', 'liverpool', 'manchester', 'newcastle', 'nottingham', 'sheffield']);
  expect(CITIES.filter(({ centre }) => !coveredAt(index, centre)).map(({ id }) => id)).toEqual(['glasgow', 'belfast']);
  expect(coveredAt(index, [-0.9733, 51.4551])).toBeNull();
  expect(coveredAt(null, ANGEL)).toBeNull();
});

it('asks only for the files that are in view', () => {
  expect(filesIn(region('london'), index.tile, boxAround(ANGEL, 250))).toEqual(['-2_1288']);
  expect(filesIn(region('london'), index.tile, [-0.13, 51.51, -0.11, 51.53])).toEqual(['-3_1287', '-3_1288', '-2_1287', '-2_1288']);
});

/** The file with the middle of a city. */
const middle = (id) => {
  const [lon, lat] = CITIES.find((city) => city.id === id).centre;
  return [id, `${Math.floor(lon / index.tile[0])}_${Math.floor(lat / index.tile[1])}`];
};
const ENGLISH = ['birmingham', 'bristol', 'leeds', 'leicester', 'liverpool', 'manchester', 'newcastle', 'nottingham', 'sheffield'].map(middle);
const SHIFTS = ['brighton', 'swansea'].map(middle);
const ALONE = ['cardiff', 'derby', 'hull', 'miltonkeynes', 'peterborough', 'plymouth', 'portsmouth', 'southampton', 'stoke', 'york'].map(middle);

it.each([
  ['by day', NOON, [['london', '-2_1288'], ['edinburgh', '-54_1398'], ['aberdeen', '-36_1428'], ['dundee', '-50_1411'], ...ENGLISH, ...SHIFTS, ...ALONE]],
  ['at night', { hour: 3, day: 'weekend' }, [...ENGLISH, ...SHIFTS]],
])('says of each street what the simulation of a fire there says, %s', (_, moment, places) => {
  for (const [id, name] of places) {
    const model = index.models[region(id).model];
    const found = streets(id, name);
    const some = found.filter((street, i) => i % Math.ceil(found.length / 12) === 0 && street.metres > 40 && street.line.length === 2);
    expect(some.length).toBeGreaterThan(1);
    for (const street of some) {
      const [[ax, ay], [bx, by]] = street.line;
      const place = [(ax + bx) / 2, (ay + by) / 2];
      const names = tilesAround(region(id), index.tile, [place, ...stationsNear(onDuty(region(id), moment.hour), place).map(({ at }) => at)]);
      const roads = names.flatMap((tile) => readTile(read(`${id}/${tile}`), tile, index.tile));
      const { engines } = simulate({ index, region: region(id), roads, place, moment });
      const told = cityEngines(region(id), model, street, moment);
      expect(Math.abs(told.first.usual - engines[0].arrives), `${id} ${street.name}`).toBeLessThan(8);
      expect(engines.map(({ order }) => order)).toEqual(Object.keys(told));
      if (told.second) expect(Math.abs(told.second.usual - engines[1].arrives), `${id} ${street.name}`).toBeLessThan(12);
    }
  }
}, 60_000);

it('keeps the usual time inside its range and the second engine behind the first, however far the station is', () => {
  for (const [id, model] of Object.entries(index.models)) {
    for (const hour of [3, 17]) {
      for (let drive = 0; drive <= 2400; drive += 60) {
        const [first, second] = ['first', 'second'].map((order) => timesFor(model, order, { hour, day: 'weekday' }, drive));
        for (const { low, usual, high } of [first, second]) expect(low < usual && usual < high, `${id}, ${drive} s`).toBe(true);
        expect(second.usual, `${id}, ${drive} s`).toBeGreaterThan(first.usual);
      }
      for (const order of ['first', 'second']) {
        for (const minutes of [5, 10, 25]) {
          const moment = { hour, day: 'weekday' };
          expect(timesFor(model, order, moment, driveWithin(model, order, moment, minutes)).usual).toBeCloseTo(minutes * 60);
        }
      }
    }
  }
});

it('takes the city in the middle of the map where the part in sight is outside every city', () => {
  const update = vi.fn();
  const entry = { reach: 'now-first' };
  vi.stubGlobal('fetch', async (url) => new Response(readFileSync(`public${url}`)));
  const inForth = { zoom: 11.8, box: [-3.3, 55.9, -3.1, 56.1], centre: [-3.19, 56.03], middle: [-3.19, 55.95] };
  const { result, unmount } = renderHook(() => useCityArrivals({ entry, update, moment: NOON, region: inForth, place: null, hidden: false }));
  return vi.waitFor(() => expect(result.current.city?.id).toBe('edinburgh'), { timeout: 5000 }).finally(() => {
    unmount();
    vi.unstubAllGlobals();
  });
});

it('sends no engine at night from a station whose crew only works by day', () => {
  const liverpool = region('liverpool');
  expect([9, 10, 19, 20].map((hour) => atNight(liverpool, hour))).toEqual([true, false, false, true]);
  expect(atNight(region('london'), 3)).toBe(false);
  const crew = (hour, name) => onDuty(liverpool, hour).stations.filter((station) => station.name === name).map((station) => station.crew);
  expect([crew(12, 'Crosby'), crew(3, 'Crosby')]).toEqual([['full-time'], []]);
  expect([crew(12, 'Formby'), crew(3, 'Formby')]).toEqual([['full-time'], ['on-call']]);
  const all = streets('liverpool', 'far');
  const crosby = liverpool.stations.findIndex(({ name }) => name === 'Crosby');
  const from = (engines) => engines.some(({ station }) => station === crosby);
  expect(all.some(({ engines }) => from(engines))).toBe(true);
  expect(all.some(({ night }) => from(night))).toBe(false);
  const [day, night] = [cityShapes(all, 'first'), cityShapes(all, 'first', true)];
  expect(night.features.some(({ properties }, i) => properties.drive > day.features[i].properties.drive)).toBe(true);
});

it('says what the times of a city rest on, and looks at the city and not its whole county', () => {
  const [street] = streets(...middle('manchester'));
  const arrivals = {
    on: true, plan: 'now', moment: NOON, status: 'ready', data: null,
    at: () => ({ stretch: street, now: cityEngines(region('manchester'), index.models.manchester, street, NOON), basis: basisOf(region('manchester')) }),
  };
  render(<WhoComes arrivals={arrivals} place={ANGEL} />);
  expect(screen.getByText(/average times the fire service publishes/)).toBeInTheDocument();
  expect(basisOf(region('dundee'))).toBe('scotland');
  expect(outlineOf(region('manchester'))[0][0]).toEqual(CITIES.find(({ id }) => id === 'manchester').box.slice(0, 2));
  expect(outlineOf(region('dundee'))).toBe(region('dundee').outline);
});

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
    at: () => ({ stretch: street, now: cityEngines(region('london'), index.models.london, street, NOON), basis: 'london' }),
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
  expect(screen.getByTestId('reach-figure')).toHaveTextContent("80% of the streets in London");
  expect(screen.queryByRole('group', { name: 'Which stations' })).toBeNull();
});

it('shows the first engine only, and says why, where the numbers of engines are not published', () => {
  const derby = region('derby');
  const [street] = streets(...middle('derby'));
  const now = cityEngines(derby, index.models.derby, street, NOON);
  expect(Object.keys(now)).toEqual(['first']);
  const figure = { on: true, plan: 'now', order: 'first', moment: NOON, status: 'ready', shares: [20, 80, 95], city: derby, chooseOrder: vi.fn() };
  const { unmount } = render(<ReachFigure arrivals={figure} nightMode={false} />);
  expect(screen.queryByRole('group', { name: 'Which engine' })).toBeNull();
  expect(screen.getByText(/does not publish how many engines each station has/)).toBeInTheDocument();
  unmount();
  render(<WhoComes arrivals={{ ...figure, data: null, at: () => ({ stretch: street, now, basis: basisOf(derby) }) }} place={ANGEL} />);
  expect(screen.queryByText('Second engine')).toBeNull();
  expect(screen.getByText(/does not publish how many engines each station has/)).toBeInTheDocument();
  expect(screen.getByText(/never checked against real times here/)).toBeInTheDocument();
  expect(['york', 'cardiff', 'leeds', 'dundee', 'london'].map((id) => basisOf(region(id)))).toEqual(['elsewhere', 'elsewhere', 'england', 'scotland', 'london']);
});

it('shows the first engine in such a city though the address asks for the second', () => {
  vi.stubGlobal('fetch', async (url) => new Response(readFileSync(`public${url}`)));
  const { centre, box } = CITIES.find(({ id }) => id === 'derby');
  const { result, unmount } = renderHook(() => useCityArrivals({ entry: { reach: 'now-second' }, update: vi.fn(), moment: NOON, region: { zoom: 11, box, centre }, place: null, hidden: false }));
  return vi.waitFor(() => {
    expect(result.current.order).toBe('first');
    expect(result.current.shares[1]).toBeGreaterThan(20);
    expect(result.current.mapState).toBeTruthy();
  }, { timeout: 5000 }).finally(() => {
    unmount();
    vi.unstubAllGlobals();
  });
});

it('finds a street of the region by name, the nearest of that name first', () => {
  const names = readNames(read('leeds/names'));
  const near = (id) => CITIES.find((city) => city.id === id).centre;
  const [first, ...others] = namedNear(names, 'church street', near('wakefield'));
  expect(others.length).toBeGreaterThan(3);
  expect(others).toHaveLength(new Set(others.map(({ at }) => at.join())).size);
  const away = [first, ...others].filter(({ name }) => name === 'Church Street').map(({ at }) => metresBetween(at, near('wakefield')));
  expect(away).toEqual([...away].sort((a, b) => a - b));
  expect(namedNear(names, 'church street', near('bradford'))[0].at).not.toEqual(first.at);
  expect(namedNear(names, 'ch', near('leeds'))).toEqual([]);
  const roads = streets('leeds', `${Math.floor(first.at[0] / index.tile[0])}_${Math.floor(first.at[1] / index.tile[1])}`);
  expect(nearestStretch({ stretches: roads }, first.at).name).toBe('Church Street');
});

it('asks for the names of the city in the middle of the map once somebody looks for a street', () => {
  const asked = [];
  vi.stubGlobal('fetch', async (url) => {
    asked.push(url);
    return new Response(readFileSync(`public${url}`));
  });
  const city = CITIES.find(({ id }) => id === 'york');
  const { result, rerender, unmount } = renderHook(({ wanted }) => useStreetNames({ wanted, region: { zoom: 12, centre: city.centre } }), { initialProps: { wanted: false } });
  expect(asked).toEqual([]);
  rerender({ wanted: true });
  return vi.waitFor(() => {
    expect(result.current).toMatchObject({ status: 'ready', where: 'York' });
    expect(result.current.find('bootham')[0].name).toBe('Bootham');
  }, { timeout: 5000 }).finally(() => {
    unmount();
    vi.unstubAllGlobals();
  });
});

it('says why no street can be found where nothing is known', () => {
  const { rerender } = render(<StreetSearch streets={{ status: 'ready', where: null, unpublished: 'Belfast', far: false }} onOpen={() => {}} />);
  expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('There are no arrival times in Belfast');
  expect(screen.queryByRole('searchbox', { hidden: true })).toBeNull();
  rerender(<StreetSearch streets={{ status: 'ready', where: null, unpublished: null, far: true }} onOpen={() => {}} />);
  expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('Zoom in to a city');
});

it('says of Belfast that its service publishes too little', () => {
  expect(unpublishedAt([-5.9301, 54.5968])).toBe('Belfast');
  expect(unpublishedAt(ANGEL)).toBeNull();
  render(<ReachMissing arrivals={{ status: 'idle', far: false, unpublished: 'Belfast' }} />);
  expect(screen.getByRole('status')).toHaveTextContent('There are no arrival times in Belfast: the fire service there does not publish');
});

it('says where the times are shown when the map is elsewhere', () => {
  const { rerender } = render(<ReachToggle arrivals={{ on: true, status: 'idle' }} shown={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('Shown in all cities of the list above but Belfast, from close enough to see one city.');
  rerender(<ReachToggle arrivals={{ on: true, status: 'ready' }} shown />);
  expect(screen.queryByRole('status')).toBeNull();
});

it('says on the map why there are no times, and offers to ask again after a failure', () => {
  const retry = vi.fn();
  const { rerender } = render(<ReachMissing arrivals={{ status: 'idle', far: false, retry }} />);
  expect(screen.getByRole('status')).toHaveTextContent('no arrival times for this place yet');
  rerender(<ReachMissing arrivals={{ status: 'idle', far: true, retry }} />);
  expect(screen.getByRole('status')).toHaveTextContent('Zoom in to a city');
  rerender(<ReachMissing arrivals={{ status: 'error', far: false, retry }} />);
  screen.getByRole('button', { name: 'Retry' }).click();
  expect(retry).toHaveBeenCalledTimes(1);
});
