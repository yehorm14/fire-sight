import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getForecastBand } from '../../forecastBands';
import CityView from './CityView';
import { createCityMap } from './cityMap';
import { WHOLE_CITY, WHOLE_UK } from './places';
import { wardTextFixture } from './testData';
import { BAR, COMPACT, PAGE_SCROLLS } from '../glass/useMedia';
import { answer as heldAt } from './uk/mapData';
import { exactOutlines } from './uk/ukRisk';
import { hasWebGL2 } from './webgl';

vi.mock('./cityMap', () => ({ createCityMap: vi.fn() }));
vi.mock('./webgl', () => ({ hasWebGL2: vi.fn() }));
// The flood panels are replaced so that this checks only what the view hands them.
vi.mock('./flood/FloodPanel', () => ({
  FloodChoices: () => null,
  FloodDetail: ({ onShow }) => (
    <button type="button" disabled={!onShow} onClick={() => onShow({ uid: 'NS56NE_2', lon: -4.2455, lat: 55.8583 })}>
      Flood list item
    </button>
  ),
}));

const DATA = 'public/data/city3d';
const json = (body) => ({ ok: true, json: async () => body, headers: new Headers() });
const city = { map: {}, fly: vi.fn(), fitOpening: vi.fn(), reveal: vi.fn(), follow: vi.fn(), update: vi.fn(), setPicked: vi.fn(), remove: vi.fn(), retryStreets: vi.fn() };
const answer = async (url) => {
  const file = /^\/data\/city3d\/((?:sources\/)?[\w-]+\.(?:geo)?json)$/.exec(url)?.[1];
  if (file) return json(JSON.parse(readFileSync(`${DATA}/${file}`, 'utf8')));
  if (url.startsWith('/data/city3d/wards/')) return json(wardTextFixture);
  if (/^\/data\/(uk-risk|uk-risk-buildings|water|places|burnt-ground|find|engines\/index)\b/.test(url)) return json(JSON.parse(readFileSync(`public${url}`, 'utf8')));
  return { ok: false, headers: new Headers() };
};

/** All of Glasgow, as the page opened before the whole UK became the opening view. */
const GLASGOW = '/?at=55.85546,-4.23207,10.50,0,0';

beforeEach(() => {
  window.history.replaceState(null, '', GLASGOW);
  hasWebGL2.mockReturnValue(true);
  createCityMap.mockResolvedValue(city);
  vi.stubGlobal('fetch', vi.fn(answer));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const go = (link) => act(() => {
  window.history.replaceState(null, '', link);
  window.dispatchEvent(new PopStateEvent('popstate'));
});

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
const menu = () => document.getElementById('city-menu');

async function mapOptions() {
  await vi.waitFor(() => expect(createCityMap).toHaveBeenCalled());
  // Lets the view take the map it was handed.
  await act(async () => {});
  return createCityMap.mock.calls[0][0];
}

it('asks for the hydrants and open water only once they are switched on, and drops their card with them', async () => {
  render(<CityView />);
  const { onPick, onReady } = await mapOptions();
  act(onReady);
  const asked = () => fetch.mock.calls.map(([url]) => url).filter((url) => /water\/(access|hydrants)/.test(url));
  expect(asked()).toEqual([]);
  openMenu();
  const toggle = within(menu()).getByRole('checkbox', { name: 'Key places and water' });
  fireEvent.click(toggle);
  expect(window.location.search).toContain('water=1');
  await vi.waitFor(() => expect(asked().filter((url) => url.endsWith('index.json'))).toHaveLength(2));
  act(() => onPick({ kind: 'water', properties: { id: 12, name: 'Loch Ness', area: 5e6, at: [-4.4, 57.3] }, wardId: null }));
  expect(await screen.findByRole('heading', { name: 'Loch Ness' })).toBeInTheDocument();
  expect(city.update).toHaveBeenLastCalledWith(expect.objectContaining({ water: expect.objectContaining({ picked: 12 }) }));
  fireEvent.click(toggle);
  expect(screen.queryByRole('heading', { name: 'Loch Ness' })).not.toBeInTheDocument();
});

it('switches the key places and the water on together, and lets the filter press one kind away', async () => {
  render(<CityView />);
  const { onReady } = await mapOptions();
  act(onReady);
  openMenu();
  fireEvent.click(within(menu()).getByRole('checkbox', { name: 'Key places and water' }));
  expect(window.location.search).toContain('essentials=1');
  expect(window.location.search).toContain('water=1');
  fireEvent.click(within(menu()).getByRole('button', { name: 'Hydrants and open water' }));
  expect(window.location.search).toContain('essentials=1');
  expect(window.location.search).not.toContain('water=1');
  expect(within(menu()).getByRole('checkbox', { name: 'Key places and water' })).toBeChecked();
  fireEvent.click(within(menu()).getByRole('button', { name: 'Care homes, schools and other places' }));
  expect(within(menu()).getByRole('checkbox', { name: 'Key places and water' })).not.toBeChecked();
  expect(window.location.search).not.toContain('essentials=1');
});

it('asks for the essential places only once they are switched on, and shows one of the list with its card', async () => {
  render(<CityView />);
  const { onReady } = await mapOptions();
  act(onReady);
  const asked = () => fetch.mock.calls.map(([url]) => url).filter((url) => /places\/(index|cells)/.test(url));
  expect(asked()).toEqual([]);
  openMenu();
  const toggle = within(menu()).getByRole('checkbox', { name: 'Key places and water' });
  fireEvent.click(toggle);
  expect(window.location.search).toContain('essentials=1');
  const list = await within(menu()).findByRole('region', { name: 'Schools', hidden: true });
  const [school] = within(list).getAllByRole('button', { hidden: true });
  fireEvent.click(school);
  expect(await screen.findByRole('heading', { name: school.textContent })).toBeInTheDocument();
  expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 15.5 }));
  expect(city.update).toHaveBeenLastCalledWith(expect.objectContaining({ essentials: expect.any(String) }));
  fireEvent.click(toggle);
  expect(screen.queryByRole('heading', { name: school.textContent })).not.toBeInTheDocument();
});

it('opens on the latest recorded year and marks forecast years as forecasts', async () => {
  render(<CityView />);
  const slider = await screen.findByRole('slider', { name: 'Financial year' });
  expect(slider).toHaveAttribute('aria-valuetext', 'FY 2025/26, 25 dwelling fires, observed');
  expect(screen.queryByText(/no uncertainty range/)).not.toBeInTheDocument();
  await mapOptions();

  fireEvent.change(slider, { target: { value: '17' } });
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('dwelling fires forecast for FY 2026/27');
  expect(screen.getByText(/no uncertainty range/)).toBeInTheDocument();
  expect(window.location.search).toContain('year=2026');
  await vi.waitFor(() => expect(city.update).toHaveBeenLastCalledWith(
    expect.objectContaining({ year: { year: '2026/2027', forecast: true } })));
});

it('reproduces the view in the URL and falls back quietly on unknown ids', async () => {
  window.history.replaceState(null, '', '/?ward=S13002975&year=2027&at=55.87,-4.3,14,45,10');
  render(<CityView />);
  expect(await screen.findByLabelText('Ward')).toHaveValue('S13002975');
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('forecast for FY 2027/28');
  expect((await mapOptions()).camera).toEqual({ center: [-4.3, 55.87], zoom: 14, pitch: 45, bearing: 10 });
});

const framed = expect.objectContaining({ bounds: expect.any(Array), bearing: 0, zoomOut: 0.2 });
const boundsOf = (id) => {
  const { geometry } = JSON.parse(readFileSync(`${DATA}/wards.geojson`, 'utf8'))
    .features.find(({ properties }) => properties.ward_id === id);
  const points = (geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()).flat();
  return [0, 1].map((end) => [0, 1].map((axis) => Math[end ? 'max' : 'min'](...points.map((point) => point[axis]))));
};
const spoken = () => document.querySelector('[role="status"][aria-atomic="true"]').textContent;

it('opens a link with a ward and no camera on that ward, and says so once', async () => {
  window.history.replaceState(null, '', '/?ward=S13002975');
  render(<CityView />);
  const { camera, onReady } = await mapOptions();
  expect(camera).toEqual(framed);
  expect(camera.bounds).toEqual(boundsOf('S13002975'));
  await act(async () => onReady());
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));
  expect(city.fly).not.toHaveBeenCalled();
});

it('does not say that the map shows the linked ward once another was chosen before it was ready', async () => {
  window.history.replaceState(null, '', '/?ward=S13002985');
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  const { onReady } = await mapOptions();
  fireEvent.change(select, { target: { value: 'S13002975' } });
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));
  await act(async () => onReady());
  // The live region is written a moment after it is asked to.
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(spoken()).toBe('Showing Calton on the map.');
});

it('shows the ward chosen in the menu or the table, and again on Back, but not one picked on the map', async () => {
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  const { onPick } = await mapOptions();
  openMenu();
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'The Clyde' })).toBeEnabled());

  fireEvent.change(select, { target: { value: 'S13002975' } });
  expect(city.fly).toHaveBeenCalledTimes(1);
  expect(city.fly.mock.calls[0][0].bounds).toEqual(boundsOf('S13002975'));
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));

  act(() => onPick({ kind: 'ward', properties: {}, wardId: 'S13002973' }));
  expect(city.fly).toHaveBeenCalledTimes(1);

  act(() => {
    window.history.replaceState(null, '', '/?ward=S13002975');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(city.fly).toHaveBeenCalledTimes(2);
  expect(city.fly.mock.calls[1][0].bounds).toEqual(boundsOf('S13002975'));
  // Back to an entry with a camera and no ward: its own camera wins, as in a link.
  act(() => {
    window.history.replaceState(null, '', '/?at=55.87000,-4.30000,14.00,45,10');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(city.fly.mock.calls[2][0]).toEqual({ center: [-4.3, 55.87], zoom: 14, pitch: 45, bearing: 10, offset: [0, 0] });
  await vi.waitFor(() => expect(spoken()).toBe('Showing that view again.'));
  expect(window.location.search).toBe('?at=55.87000,-4.30000,14.00,45,10');
});

it('goes Back to a chosen default ward, not to the camera of the ward it was chosen from', async () => {
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  const { onCamera } = await mapOptions();
  fireEvent.change(select, { target: { value: 'S13002975' } });
  act(() => onCamera('55.84685,-4.21638,12.54,45,0'));
  // Another ward is chosen before the flight to the default ward has written its camera.
  fireEvent.change(select, { target: { value: 'S13002976' } });
  expect(window.location.search).toContain('ward=S13002976');
  fireEvent.change(select, { target: { value: 'S13002967' } });
  await act(async () => {
    const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
    window.history.back();
    await popped;
  });
  expect(select).toHaveValue('S13002976');
  expect(city.fly.mock.lastCall[0].bounds).toEqual(boundsOf('S13002976'));
  await vi.waitFor(() => expect(spoken()).toBe('Showing Anderston/City/Yorkhill on the map.'));
});

it.each(['?year=2026', '?at=55.84685,-4.21638,14.00,45,0'])('goes Back to the default ward chosen in the table from %s, and then to that view', async (link) => {
  window.history.replaceState(null, '', `/${link}`);
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  const { camera } = await mapOptions();
  const choose = (name) => fireEvent.click(screen.getByRole('button', { name, hidden: true }));
  const back = () => act(async () => {
    const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
    window.history.back();
    await popped;
  });
  choose('Anderston/City/Yorkhill');
  expect(window.location.search).toContain('ward=S13002976');
  // Another ward is chosen before the flight to the default ward has written its camera.
  choose('Calton');
  await back();
  expect(select).toHaveValue('S13002976');
  expect(city.fly.mock.lastCall[0].bounds).toEqual(boundsOf('S13002976'));
  await vi.waitFor(() => expect(spoken()).toBe('Showing Anderston/City/Yorkhill on the map.'));
  await back();
  expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining(camera));
  expect(window.location.search).toBe(link);
});

it('adds no history entry for a pick of the default ward where the link names no ward', async () => {
  const push = vi.spyOn(window.history, 'pushState');
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  act(() => onPick({ kind: 'ward', properties: {}, wardId: 'S13002976' }));
  expect(push).not.toHaveBeenCalled();
  expect(window.location.search).toBe(GLASGOW.slice(1));
  push.mockRestore();
});

it('returns to the whole city on Back to a page that opened over Glasgow with no view of its own', async () => {
  window.history.replaceState(null, '', '/?year=2026');
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  const { camera, onCamera } = await mapOptions();
  expect(camera).toEqual(WHOLE_CITY);
  openMenu();
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'The Clyde' })).toBeEnabled());
  fireEvent.change(select, { target: { value: 'S13002975' } });
  act(() => onCamera('55.85000,-4.22000,12.80,45,0'));
  await go('/?year=2026');
  expect(city.fly).toHaveBeenLastCalledWith(camera);
  await vi.waitFor(() => expect(spoken()).toBe('Showing all of Glasgow.'));
  act(() => onCamera('55.87000,-4.25080,15.00,60,-24'));
  expect(window.location.search).toContain('at=55.87000,-4.25080,15.00,60,-24');
});

it('frames a ward chosen from the table', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  await mapOptions();
  fireEvent.click(screen.getByRole('button', { name: 'Calton', hidden: true }));
  await vi.waitFor(() => expect(city.fly).toHaveBeenCalledWith(framed));
});

it('ignores a ward and year that do not exist', async () => {
  window.history.replaceState(null, '', '/?ward=S99999999&year=abc');
  render(<CityView />);
  expect(await screen.findByLabelText('Ward')).toHaveValue('S13002976');
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('observed in FY 2025/26');
});

const look = { at: [-4.25, 55.86], area: 640, street: 'High Street', uses: { food: 2, shop: 1 }, streets: true };

it('shows a picked block and follows its ward', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  const properties = { uid: 'NS56NE_1', height: 32.8, highest: 82.4 };
  act(() => onPick({ kind: 'block', properties, look, wardId: 'S13002975' }));
  expect(screen.getByRole('heading', { name: 'Building near High Street' })).toBeInTheDocument();
  expect(screen.getByLabelText('Ward')).toHaveValue('S13002975');
});

it('lets the flood panel move the map to a listed block', async () => {
  window.history.replaceState(null, '', '/?flood=river-high');
  render(<CityView />);
  await mapOptions();
  openMenu();
  const item = await screen.findByRole('button', { name: 'Flood list item' });
  await vi.waitFor(() => expect(item).toBeEnabled());
  fireEvent.click(item);
  await vi.waitFor(() => expect(city.setPicked).toHaveBeenCalledWith('NS56NE_2'));
  expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ center: [-4.2455, 55.8583] }));
  await vi.waitFor(() => expect(spoken()).toBe('Showing the block NS56NE_2, on the map.'));
});

it('keys the map while a flood scenario is on, and not while floods are off', async () => {
  window.history.replaceState(null, '', '/?flood=river-high');
  render(<CityView />);
  const key = await screen.findByRole('group', { name: 'Flood map key' });
  expect(key).toHaveTextContent("SEPA's map shows: River flooding, high likelihood");
  // SEPA's credit has to be in sight with its map, so the key is on the glass and not in the closed menu.
  expect(key.closest('.city-drop')).not.toBeNull();
  expect(menu()).not.toBeVisible();
  act(() => {
    window.history.replaceState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(screen.queryByRole('group', { name: 'Flood map key' })).not.toBeInTheDocument();
});

it('names the layer that failed and keeps the slider', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('terrain'));
  expect(screen.getByText(/Terrain could not load/)).toBeInTheDocument();
  expect(screen.getByRole('slider')).toBeEnabled();
});

it('stops naming a failure of a layer that is off, and starts afresh when it comes back', async () => {
  window.history.replaceState(null, '', `${GLASGOW}&water=1`);
  render(<CityView />);
  await screen.findByRole('slider');
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('open-water'));
  expect(screen.getByText(/Some open water could not load/)).toBeInTheDocument();
  openMenu();
  const toggle = within(menu()).getByRole('checkbox', { name: 'Key places and water' });
  fireEvent.click(toggle);
  expect(screen.queryByText(/Some open water could not load/)).toBeNull();
  fireEvent.click(toggle);
  expect(screen.queryByText(/Some open water could not load/)).toBeNull();
});

it('says with the menu closed that the essential places did not load, and asks again', async () => {
  let broken = true;
  vi.stubGlobal('fetch', vi.fn((url) => (broken && url.includes('/places/') ? Promise.resolve({ ok: false, headers: new Headers() }) : answer(url))));
  window.history.replaceState(null, '', `${GLASGOW}&essentials=1`);
  render(<CityView />);
  const retry = await screen.findByRole('button', { name: 'Retry places' });
  expect(retry.closest('[role="status"]')).toHaveTextContent('The care homes, schools and other places could not load.');
  broken = false;
  fireEvent.click(retry);
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Retry places' })).toBeNull());
  await vi.waitFor(() => expect(city.update).toHaveBeenLastCalledWith(expect.objectContaining({ essentials: expect.any(String) })));
});

it('puts the failure notices on the glass, above the ward, with the menu closed', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('buildings'));
  const notice = screen.getByText(/Some buildings could not load/);
  expect(notice).toBeVisible();
  expect(notice.compareDocumentPosition(screen.getByLabelText('Ward')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('keeps every panel working without WebGL2 and never creates the map', async () => {
  hasWebGL2.mockReturnValue(false);
  window.history.replaceState(null, '', '/?flood=river-high');
  render(<CityView />);
  expect(screen.getByRole('heading', { name: 'The full map is not available in this browser' })).toBeInTheDocument();
  const slider = await screen.findByRole('slider');
  fireEvent.change(slider, { target: { value: '0' } });
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('observed in FY 2009/10');
  openMenu();
  expect(screen.getByRole('button', { name: 'Flood list item' })).toBeDisabled();
  expect(createCityMap).not.toHaveBeenCalled();
  // There is no map, so nothing to say about moving it.
  expect(screen.queryByText('How to use the map')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Calton: \d+ dwelling fires$/ }));
  expect(screen.getByLabelText('Ward')).toHaveValue('S13002975');
});

it('shows the fallback when the map cannot start', async () => {
  createCityMap.mockRejectedValue(new Error('no context'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  render(<CityView />);
  expect(await screen.findByRole('heading', { name: 'The map could not start' })).toBeInTheDocument();
  expect(screen.getByRole('slider')).toBeInTheDocument();
});

it('states source, licence and date for the fire and building data', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const entry = (name) => screen.getByText(name, { selector: '.city-credits li > strong' }).closest('li');
  // The fire record's date is when the counts were published, which says nothing about a forecast year.
  await vi.waitFor(() => expect(entry('Fires and ward shapes')).toHaveTextContent('SFRS counts published: 2026-10-30.'));
  expect(entry('Fires and ward shapes')).not.toHaveTextContent('Date:');
  expect(entry('Buildings')).toHaveTextContent('Date: 2025-03-10.');
});

it('marks the step of the colour key that the chosen ward has on the map', async () => {
  render(<CityView />);
  const figure = await screen.findByTestId('ward-figure');
  const band = getForecastBand(Number(figure.querySelector('strong').textContent));
  const chosen = screen.getByText('(the chosen ward)').closest('li');
  expect(chosen).toHaveClass(`city-step-${band.id}`);
});

it('explains when the city data cannot load', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, headers: new Headers() })));
  render(<CityView />);
  expect(await screen.findByText('The city data could not load.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});

const block = { uid: 'NS56NE_1', height: 32.8, highest: 82.4, estimated: false };

function narrow(...queries) {
  vi.stubGlobal('matchMedia', (query) => ({
    matches: queries.includes(query),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

it('puts the picked block card beside the map on a wide screen and on the glass over a narrow one', async () => {
  const { unmount } = render(<CityView />);
  await screen.findByRole('slider');
  const wideMap = await mapOptions();
  act(() => wideMap.onPick({ kind: 'block', properties: block, look, wardId: null }));
  const wide = screen.getByRole('region', { name: 'Building near High Street' });
  // It answers a pick on the map, so it is in sight with the menu closed.
  expect(wide.closest('aside')).not.toBeNull();
  expect(menu()).not.toContainElement(wide);
  expect(wide).toBeVisible();
  unmount();
  vi.clearAllMocks();

  narrow(COMPACT);
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  act(() => onPick({ kind: 'block', properties: block, look, wardId: null }));
  const card = screen.getByRole('region', { name: 'Building near High Street' });
  expect(card.closest('.city-drop')).not.toBeNull();
  expect(card).toBeVisible();
});

it('opens the menu with one button and closes it with the same one or with Escape', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const button = screen.getByRole('button', { name: 'Menu' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(button).toHaveAttribute('aria-controls', 'city-menu');
  expect(menu()).not.toBeVisible();
  fireEvent.click(button);
  expect(button).toHaveAccessibleName('Close');
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(menu()).toBeVisible();
  // Beside the map on a wide screen, so the map and the years stay in use.
  expect(document.querySelector('[inert]')).toBeNull();
  fireEvent.click(button);
  expect(menu()).not.toBeVisible();
  fireEvent.click(button);
  const night = screen.getByLabelText('Night mode');
  night.focus();
  fireEvent.keyDown(night, { key: 'Escape' });
  expect(menu()).not.toBeVisible();
  expect(button).toHaveFocus();
});

it('closes the menu beside the map too when a fire is to be placed on that map', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  await mapOptions();
  openMenu();
  fireEvent.click(screen.getByRole('button', { name: 'Start a fire, and watch the engines come' }));
  expect(menu()).not.toBeVisible();
  expect(screen.getByRole('heading', { name: 'Where is the fire?' })).toBeVisible();
});

it('closes the menu on a phone when a choice in it moves the map, which it covers', async () => {
  narrow(COMPACT);
  render(<CityView />);
  await screen.findByRole('slider');
  await mapOptions();
  openMenu();
  // Nothing behind the menu can be reached while it covers it.
  expect(document.querySelector('.city-stage')).toHaveAttribute('inert');
  expect(document.getElementById('city-controls')).toHaveAttribute('inert');
  fireEvent.click(screen.getByLabelText('Night mode'));
  expect(menu()).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'The Clyde' }));
  expect(city.fly).toHaveBeenCalled();
  expect(menu()).not.toBeVisible();
  expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus();
  expect(document.querySelector('[inert]')).toBeNull();
});

it('puts a street map notice under the flood key on a narrow screen, so that the key is not pushed down', async () => {
  narrow(COMPACT);
  window.history.replaceState(null, '', '/?flood=river-high');
  render(<CityView />);
  const key = await screen.findByRole('group', { name: 'Flood map key' });
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('openmaptiles'));
  const notice = screen.getByText(/Streets and names could not load/).closest('[role="status"]');
  expect(key.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('says once, politely, what a pick or a flight did, and leaves the card silent', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  const announced = () => screen.getAllByRole('status').find((item) => item.className.includes('city-visually-hidden'));
  expect(announced()).toBeEmptyDOMElement();

  openMenu();
  // The place buttons stay disabled until the view has rendered with the map.
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'The Clyde' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'The Clyde' }));
  expect(city.fly).toHaveBeenCalled();
  expect(announced()).toHaveTextContent('Moved the map to The Clyde.');
  fireEvent.click(screen.getByRole('button', { name: 'Glasgow' }));
  expect(announced()).toHaveTextContent('Showing all of Glasgow.');

  act(() => onPick({ kind: 'block', properties: block, look, wardId: 'S13002975' }));
  expect(announced()).toHaveTextContent('Selected: Building near High Street.');
  expect(screen.getByRole('region', { name: 'Building near High Street' })).not.toHaveAttribute('aria-live');

  act(() => onPick({ kind: 'ward', properties: {}, wardId: 'S13002967' }));
  expect(announced()).toHaveTextContent('Selected ward Linn.');
});

it('announces Play and Pause, which change the year without moving focus', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const announced = () => screen.getAllByRole('status').find((item) => item.className.includes('city-visually-hidden'));
  fireEvent.click(screen.getByRole('button', { name: 'Play years' }));
  expect(announced()).toHaveTextContent('Playing the years.');
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(announced()).toHaveTextContent(/Paused at FY 20\d\d\/\d\d, \d+ dwelling fires, (observed|forecast)\./);
});

it('skips the map to the ward and year controls', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  fireEvent.click(screen.getByRole('link', { name: 'Skip the map' }));
  expect(document.getElementById('city-controls')).toHaveFocus();
  expect(within(document.getElementById('city-controls')).getByLabelText('Ward')).toBeInTheDocument();
  expect(window.location.hash).toBe('');
});

it('keeps the list of wards closed in the menu', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const table = screen.getByText('All 23 wards').closest('details');
  expect(table).not.toHaveAttribute('open');
  expect(menu()).toContainElement(table);
});

it('describes how to move the map without a mouse, and ties the description to the map', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  expect(document.getElementById('city-map-help')).toHaveTextContent('Arrow keys move the map');
  expect(screen.getByText('How to use the map')).toBeInTheDocument();
  expect(screen.getByText(/^Touch: one finger moves the map/)).toBeInTheDocument();
  expect(screen.getByText(/^Mouse: drag to move, scroll to zoom/)).toBeInTheDocument();
});

it('brings a station picked from the list to rest above its card on a narrow screen', async () => {
  narrow(COMPACT);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
  render(<CityView />);
  const { onReady } = await mapOptions();
  act(onReady);
  const list = (await within(menu()).findByText('Nearest to here')).closest('details');
  await vi.waitFor(() => expect(within(list).getAllByRole('button', { hidden: true })[0]).toBeEnabled());
  fireEvent.click(within(list).getAllByRole('button', { hidden: true })[0]);
  expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 15.5, offset: [0, -240] }));
  vi.restoreAllMocks();
});

it('says that one finger scrolls the page only where it does', async () => {
  narrow(COMPACT);
  const { unmount } = render(<CityView />);
  await screen.findByRole('slider');
  expect(screen.getByText(/^Touch: one finger moves the map/)).toBeInTheDocument();
  unmount();
  narrow(COMPACT, PAGE_SCROLLS);
  render(<CityView />);
  await screen.findByRole('slider');
  expect(screen.getByText(/^Touch: one finger scrolls the page/)).toBeInTheDocument();
  expect(screen.getByText(/^Mouse: drag to move, hold Ctrl \(Cmd on a Mac\) and scroll to zoom/)).toBeInTheDocument();
});

it('has one page heading and the menu below it', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  openMenu();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  const names = screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent);
  expect(names[0]).toBe('Menu');
});

it('offers nothing that needs the map until there is one, and says nothing it has not done', async () => {
  let made;
  createCityMap.mockReturnValue(new Promise((done) => { made = done; }));
  window.history.replaceState(null, '', '/?flood=river-high');
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  await mapOptions();
  openMenu();
  const clyde = screen.getByRole('button', { name: 'The Clyde' });
  const item = await screen.findByRole('button', { name: 'Flood list item' });
  expect(screen.getByText('Loading the map…')).toBeInTheDocument();
  expect(clyde).toBeDisabled();
  expect(item).toBeDisabled();
  fireEvent.click(clyde);
  fireEvent.click(item);
  fireEvent.change(select, { target: { value: 'S13002975' } });
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(spoken()).toBe('');

  await act(async () => made(city));
  expect(screen.queryByText('Loading the map…')).not.toBeInTheDocument();
  expect(clyde).toBeEnabled();
  // The ward chosen while waiting is shown now, and only now said.
  expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ bounds: boundsOf('S13002975') }));
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));
});

it('shows what Back asks for before there is a map, once there is one', async () => {
  let made;
  createCityMap.mockReturnValue(new Promise((done) => { made = done; }));
  window.history.replaceState(null, '', '/?year=2026');
  render(<CityView />);
  fireEvent.change(await screen.findByLabelText('Ward'), { target: { value: 'S13002975' } });
  await mapOptions();
  act(() => {
    window.history.replaceState(null, '', '/?year=2026');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(spoken()).toBe('');
  await act(async () => made(city));
  expect(city.fly.mock.calls).toEqual([[WHOLE_CITY]]);
  await vi.waitFor(() => expect(spoken()).toBe('Showing all of Glasgow.'));
});

it('offers Retry for the streets alone and clears the notice while it tries', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('terrain'));
  expect(screen.queryByRole('button', { name: 'Retry streets' })).not.toBeInTheDocument();
  let answerStreets;
  city.retryStreets.mockReturnValue(new Promise((done) => { answerStreets = done; }));
  act(() => onSourceError('openmaptiles'));
  fireEvent.click(screen.getByRole('button', { name: 'Retry streets' }));
  expect(city.retryStreets).toHaveBeenCalled();
  expect(screen.queryByText(/Streets and names could not load/)).not.toBeInTheDocument();
  expect(screen.getByText(/Terrain could not load/)).toBeInTheDocument();
  await act(async () => answerStreets(true));
  await vi.waitFor(() => expect(spoken()).toBe('Streets and names loaded.'));
});

const LEEDS = 'E08000035';
const around = ([lon, lat], zoom, inGlasgow = false) => ({ zoom, box: [lon - 0.1, lat - 0.1, lon + 0.1, lat + 0.1], centre: [lon, lat], inGlasgow });
const overLeeds = around([-1.549, 53.801], 11);
const asked = (part) => fetch.mock.calls.map(([url]) => url).filter((url) => url.includes(part));
const mapped = () => city.update.mock.lastCall[0];
const WARD_OF = Object.fromEntries(Object.entries(JSON.parse(readFileSync('public/data/uk-risk/names-1/england/E08000035.json', 'utf8')))
  .flatMap(([ward, areas]) => areas.map((area) => [area, ward])));

it('asks for nothing about the UK while the map is about Glasgow', async () => {
  render(<CityView />);
  await mapOptions();
  expect(asked('uk-risk')).toEqual([]);
  expect(createCityMap.mock.calls[0][0].state).toMatchObject({ uk: null, elsewhere: false });
});

it('asks for nothing of Glasgow and no source records while the whole UK shows, until the menu is opened', async () => {
  window.history.replaceState(null, '', '/');
  render(<CityView />);
  const { onReady, onRegion } = await mapOptions();
  act(onReady);
  await screen.findByTestId('uk-figure');
  const ofCity = () => asked('city3d/').filter((url) => !url.endsWith('wards.geojson'));
  expect(ofCity()).toEqual([]);
  expect(asked('sources/')).toEqual([]);
  expect(mapped()).toMatchObject({ contours: false, place: null });
  act(() => onRegion(overLeeds));
  await vi.waitFor(() => expect(ofCity()).toEqual(['/data/city3d/sites.geojson']));
  openMenu();
  await vi.waitFor(() => expect(asked('sources/').length).toBeGreaterThan(15));
  act(() => onRegion(around([-4.25, 55.86], 10, true)));
  await vi.waitFor(() => expect(mapped().contours).toBe(true));
  expect(asked('floods.json')).not.toEqual([]);
});

it('describes the council in the middle of the map from high up, and loads no small areas for it', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(around([-1.549, 53.801], 6)));
  expect(await screen.findByTestId('uk-figure')).toHaveTextContent(/^\d+% of the areas in Leeds are in the riskiest tenth of England$/);
  expect(screen.getByLabelText('Council')).toHaveValue(LEEDS);
  expect(screen.getByText(/A rank within England, learned from its own fires\. It does not say that a building will burn\./)).toBeInTheDocument();
  expect(screen.queryByRole('slider', { name: 'Financial year' })).not.toBeInTheDocument();
  await vi.waitFor(() => expect(mapped()).toMatchObject({ elsewhere: true, flood: null, uk: { measure: 'homes', council: LEEDS, areas: null } }));
  expect(asked(LEEDS)).toEqual([]);

  act(() => onRegion(around([-4.25, 55.86], 10, true)));
  expect(screen.getByLabelText('Ward')).toBeInTheDocument();
  expect(mapped()).toMatchObject({ uk: null, elsewhere: false });
});

it('describes a small area once it is pressed, for homes and for commercial buildings, and Back lets go of it', async () => {
  render(<CityView />);
  const { onRegion, onPick } = await mapOptions();
  act(() => onRegion(overLeeds));
  await vi.waitFor(() => expect(mapped().uk?.bare).toContain(LEEDS), { timeout: 5000 });
  const { rows: [[area, name, score, , low, high, buildings]] } = JSON.parse(readFileSync(`public/data/uk-risk/2026-27.1/england/${LEEDS}.json`, 'utf8'));
  expect(screen.queryByText('(the one described)')).not.toBeInTheDocument();
  act(() => onPick({ kind: 'area', properties: { council: LEEDS, area, name }, wardId: null }));
  const card = await screen.findByRole('region', { name: WARD_OF[area] });
  expect(card).toHaveTextContent(`Small area ${name} in Leeds`);
  expect(card).toHaveTextContent(`Fewer than in ${100 - score} of every 100 small areas of England. In 2026/27 likely ${low} to ${high}.`);
  expect(screen.getByTestId('uk-figure')).toHaveTextContent('of the areas in Leeds');
  expect(screen.getByText('(the one described)')).toBeInTheDocument();
  expect(screen.getByText(`Selected the small area ${name}. Its card is open.`)).toBeInTheDocument();
  expect(window.location.search).toContain(`place=${LEEDS}.${area}`);
  await vi.waitFor(() => expect(mapped().uk.area).toBe(area));

  fireEvent.click(screen.getByRole('button', { name: 'Commercial buildings' }));
  expect(card).toHaveTextContent(`Fewer than in ${100 - buildings} of every 100`);
  expect(window.location.search).toContain('risk=buildings');

  go('/');
  expect(screen.queryByRole('region', { name: WARD_OF[area] })).toBeNull();
});

it('has the names of the small areas of the council in view before one is pressed, and not from high up', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion({ ...overLeeds, zoom: 8 }));
  await screen.findByTestId('uk-figure');
  await vi.waitFor(() => expect(mapped().uk?.council).toBe(LEEDS));
  expect(asked('names-1')).toEqual([]);
  act(() => onRegion(overLeeds));
  await vi.waitFor(() => expect(asked('names-1')).toEqual([`/data/uk-risk/names-1/england/${LEEDS}.json`]));
});

it('lets go of a small area when its card is closed or something else is pressed, and keeps the council', async () => {
  render(<CityView />);
  const { onRegion, onPick } = await mapOptions();
  act(() => onRegion(overLeeds));
  await vi.waitFor(() => expect(mapped().uk?.bare).toContain(LEEDS), { timeout: 5000 });
  const { rows: [[area, name]] } = JSON.parse(readFileSync(`public/data/uk-risk/2026-27.1/england/${LEEDS}.json`, 'utf8'));
  const press = () => act(() => onPick({ kind: 'area', properties: { council: LEEDS, area, name }, wardId: null }));
  press();
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
  expect(screen.queryByText('How likely are fires here?')).toBeNull();
  expect(window.location.search).toMatch(new RegExp(`place=${LEEDS}(&|$)`));
  press();
  expect(await screen.findByText('How likely are fires here?')).toBeInTheDocument();
  act(() => onPick({ kind: 'street', properties: { id: null, name: 'Park Row', at: [-1.548, 53.798] }, wardId: null }));
  expect(screen.getByRole('heading', { name: 'Park Row' })).toBeInTheDocument();
  expect(window.location.search).not.toContain(area);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText('How likely are fires here?')).toBeNull();
});

it('puts the card of a small area in place of a building when it is chosen from the list, and a fire in place of that', async () => {
  render(<CityView />);
  const { onReady, onRegion, onPick } = await mapOptions();
  act(onReady);
  act(() => onRegion(overLeeds));
  act(() => onPick({ kind: 'street', properties: { id: null, name: 'Park Row', at: [-1.548, 53.798] }, wardId: null }));
  await screen.findByTestId('uk-figure');
  openMenu();
  const details = within(menu()).getByText('Riskiest areas in Leeds').closest('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
  const [first] = await within(details).findAllByRole('button', {}, { timeout: 5000 });
  fireEvent.click(first);
  expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ clear: { right: 30 } }));
  expect(screen.queryByRole('heading', { name: 'Park Row' })).toBeNull();
  expect(await screen.findByText(/^Small area .+ in Leeds$/)).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Simulate a fire and watch the engines' }, { timeout: 5000 }));
  expect(screen.queryByText(/^Small area .+ in Leeds$/)).toBeNull();
  expect(window.location.search).toContain('fire=');
  expect(window.location.search).toMatch(new RegExp(`place=${LEEDS}(&|$)`));
});

it('frames the small area of a link clear of its card, and a council by the whole free map', async () => {
  window.history.replaceState(null, '', `/?place=${LEEDS}.E01011361`);
  const { unmount } = render(<CityView />);
  await mapOptions();
  await vi.waitFor(() => expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ bounds: expect.any(Array), clear: { right: 30 } })), { timeout: 4000 });
  unmount();
  vi.clearAllMocks();
  window.history.replaceState(null, '', `/?place=${LEEDS}`);
  render(<CityView />);
  await vi.waitFor(() => expect(city.fly).toHaveBeenCalledWith(expect.not.objectContaining({ clear: expect.anything() })), { timeout: 4000 });
});

it('draws the small area around a pressed street, and says how likely fires are there', async () => {
  render(<CityView />);
  const { onRegion, onPick } = await mapOptions();
  act(() => onRegion(overLeeds));
  act(() => onPick({ kind: 'street', properties: { id: null, name: 'Park Row', at: [-1.5479, 53.7974] }, wardId: null }));
  expect(await screen.findByText(/^Street in .+, Leeds$/, {}, { timeout: 5000 })).toBeInTheDocument();
  await vi.waitFor(() => expect(mapped().uk.area).toMatch(/^E01/));
  expect(mapped().uk.council).toBe(LEEDS);
  expect(window.location.search).not.toContain('place=');
});

describe('the exact outlines of the small areas', () => {
  /** In another small area, and in another council, by the simple outlines. */
  const [NEXT_AREA, NEXT_COUNCIL] = [{ at: [-1.58, 53.8242], area: 'E01011692' }, { at: [-1.4259, 53.9285], area: 'E01011706' }];
  const press = (onPick, at) => act(() => onPick({ kind: 'street', properties: { id: null, name: 'Park Row', at }, wardId: null }));
  const drawn = async (area) => (await heldAt({ url: mapped().uk.areas })).data.features.find(({ properties }) => properties.area === area)?.geometry;
  const exact = () => exactOutlines(JSON.parse(readFileSync(`public/data/uk-risk/shapes-near-1/england/${LEEDS}.json`, 'utf8')));

  it.each([['small area', NEXT_AREA], ['council', NEXT_COUNCIL]])('tells about the %s that a street is really in', async (_, { at, area }) => {
    render(<CityView />);
    const { onRegion, onPick } = await mapOptions();
    act(() => onRegion(around(at, 15)));
    press(onPick, at);
    const seen = new Set();
    await vi.waitFor(() => {
      seen.add(mapped().uk?.area ?? null);
      expect(mapped().uk.area).toBe(area);
    }, { timeout: 5000 });
    expect([...seen]).toEqual([null, area]);
    expect(screen.getByText(/^Street in .+, Leeds$/)).toBeInTheDocument();
  });

  it('makes do with the simple outlines where the exact ones could not load', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('shapes-near') ? { ok: false, headers: new Headers() } : answer(url))));
    render(<CityView />);
    const { onRegion, onPick } = await mapOptions();
    act(() => onRegion(around(NEXT_AREA.at, 15)));
    press(onPick, NEXT_AREA.at);
    expect(await screen.findByText(/^Street in .+, Leeds$/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('Some areas could not load.')).not.toBeInTheDocument();
  });

  it('are drawn from close by only, and until they have come the simple ones are', async () => {
    render(<CityView />);
    const { onRegion } = await mapOptions();
    act(() => onRegion(overLeeds));
    await vi.waitFor(async () => expect(await drawn(NEXT_AREA.area)).toBeTruthy(), { timeout: 5000 });
    const simple = await drawn(NEXT_AREA.area);
    expect(simple).not.toEqual(exact()[NEXT_AREA.area]);
    expect(asked('shapes-near')).toEqual([]);
    act(() => onRegion({ ...overLeeds, zoom: 13 }));
    await vi.waitFor(async () => expect(await drawn(NEXT_AREA.area)).toEqual(exact()[NEXT_AREA.area]), { timeout: 5000 });
    expect(asked('shapes-near').length).toBeLessThan(6);
  });
});

it('shows the burnt ground of Scotland once it is switched on, and drops its card with it', async () => {
  render(<CityView />);
  const { onRegion, onPick, onReady } = await mapOptions();
  act(onReady);
  act(() => onRegion(overLeeds));
  openMenu();
  expect(asked('burnt-ground')).toEqual([]);
  const toggle = within(menu()).getByRole('checkbox', { name: 'Burnt ground (Scotland)' });
  fireEvent.click(toggle);
  expect(window.location.search).toContain('burnt=1');
  fireEvent.click(await within(menu()).findByRole('button', { name: 'Dava-Carrbridge' }));
  expect(screen.getByRole('region', { name: 'Wildfire: Dava-Carrbridge' })).toHaveTextContent('9,679 hectares');
  expect(mapped().burnt.picked).toBe(0);
  act(() => onPick({ kind: 'burnt', properties: { id: 5, by: 'program', date: '2025-04-03', area: 40 }, wardId: null }));
  expect(screen.getByRole('region', { name: 'Burnt ground' })).toBeInTheDocument();
  fireEvent.click(toggle);
  expect(screen.queryByRole('region', { name: 'Burnt ground' })).not.toBeInTheDocument();
  expect(mapped().burnt).toBeNull();
});

it('shows the fires counted in each year, for a council and for a picked area, once asked for', async () => {
  const { years, areas } = JSON.parse(readFileSync(`public/data/uk-risk/history-1/england/${LEEDS}.json`, 'utf8'));
  const total = (kind, at) => Object.values(areas).reduce((sum, counts) => sum + counts[kind][at], 0);
  render(<CityView />);
  const { onRegion, onPick } = await mapOptions();
  act(() => onRegion(overLeeds));
  await vi.waitFor(() => expect(mapped().uk?.bare).toContain(LEEDS), { timeout: 5000 });
  openMenu();
  const details = within(menu()).getByText('Fires by year in Leeds').closest('details');
  expect(asked('history-1')).toEqual([]);
  details.open = true;
  fireEvent(details, new Event('toggle'));
  const last = years.length - 1;
  const slider = await within(details).findByRole('slider', { name: 'Year of the chart' });
  const words = () => within(details).getByTestId('fires-of-year').textContent;
  expect(words()).toBe(`2025/26: ${total(0, last).toLocaleString('en-GB')} home fires.`);
  fireEvent.change(slider, { target: { value: '0' } });
  expect(words()).toBe(`2017/18: ${total(0, 0).toLocaleString('en-GB')} home fires.`);

  const [area, counts] = Object.entries(areas)[0];
  act(() => onPick({ kind: 'area', properties: { council: LEEDS, area, name: 'x' }, wardId: null }));
  await vi.waitFor(() => expect(words()).toBe(`2017/18: ${counts[0][0]} home fire${counts[0][0] === 1 ? '' : 's'}.`));
  expect(asked('history-1')).toHaveLength(1);
});

it('offers no fires by year in Wales, which publishes none by small area', async () => {
  window.history.replaceState(null, '', '/?place=W06000015');
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(around([-3.18, 51.48], 10)));
  expect(await screen.findByLabelText('Council')).toHaveValue('W06000015');
  openMenu();
  expect(within(menu()).queryByText(/^Fires by year/)).not.toBeInTheDocument();
});

it('draws the flood zones outside Glasgow once they are switched on, with their key', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(overLeeds));
  await vi.waitFor(() => expect(mapped().uk?.council).toBe(LEEDS), { timeout: 5000 });
  openMenu();
  expect(mapped().zones).toBe(false);
  fireEvent.click(within(menu()).getByRole('checkbox', { name: 'Flood zones (Great Britain)' }));
  expect(window.location.search).toContain('zones=1');
  expect(mapped().zones).toBe(true);
  expect(screen.getByRole('group', { name: 'Flood zones key' })).toHaveTextContent('Environment Agency');
  act(() => onRegion(around([-4.25, 55.86], 10, true)));
  expect(mapped().zones).toBe(false);
  expect(screen.queryByRole('group', { name: 'Flood zones key' })).not.toBeInTheDocument();
});

it("shows London's building levels from close by, and the level of a building that is pressed", async () => {
  window.history.replaceState(null, '', `${GLASGOW}&risk=buildings`);
  render(<CityView />);
  const { onRegion, onPick } = await mapOptions();
  const CITY_OF_LONDON = 'E09000001';
  act(() => onRegion(around([-0.09, 51.514], 12)));
  await vi.waitFor(() => expect(mapped().uk?.bare).toContain(CITY_OF_LONDON), { timeout: 5000 });
  expect(asked('uk-risk-buildings')).toEqual([]);
  expect(mapped().uk.listed).toBeNull();

  act(() => onRegion({ ...around([-0.09, 51.514], 15), box: [-0.092, 51.513, -0.088, 51.515] }));
  await vi.waitFor(() => expect(mapped().uk.listed).toHaveLength(1), { timeout: 5000 });
  expect(screen.getByText(/Buildings with a risk level/)).toHaveTextContent('HighestHighRaised');

  const { features } = JSON.parse(readFileSync(`public/data/uk-risk-buildings/2026-27.1/london/${CITY_OF_LONDON}.json`, 'utf8'));
  const { geometry } = features.find(({ properties }) => properties.level === 3);
  const corners = geometry.coordinates[0];
  const [xs, ys] = [0, 1].map((axis) => corners.map((corner) => corner[axis]));
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const look = { at: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box, area: null, street: null, uses: {}, streets: true };
  act(() => onPick({ kind: 'block', properties: { height: null }, look, wardId: null }));
  const card = screen.getByRole('region', { name: 'Building' });
  await vi.waitFor(() => expect(card).toHaveTextContent('Highest. In the years tested, about 1 in 13 buildings at this level had a fire in a year.'));
}, 15_000);

it('lists the riskiest areas and flies to the one chosen', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(overLeeds));
  await screen.findByTestId('uk-figure');
  openMenu();
  expect(within(menu()).getByLabelText('Moving traffic and people (simulated)')).not.toBeChecked();
  const details = within(menu()).getByText('Riskiest areas in Leeds').closest('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
  await vi.waitFor(() => expect(within(details).getAllByRole('row')).toHaveLength(13), { timeout: 5000 });
  const scores = within(details).getAllByRole('cell').map(({ textContent }) => Number(textContent));
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
  fireEvent.click(within(details).getAllByRole('button')[0]);
  expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ bounds: expect.any(Array) }));
  expect(window.location.search).toContain(`place=${LEEDS}.E`);
});

it('flies to a council chosen by name', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(around([-3, 54.5], 5)));
  fireEvent.change(await screen.findByLabelText('Council'), { target: { value: 'W06000015' } });
  expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ bounds: expect.any(Array) }));
  expect(window.location.search).toContain('place=W06000015');
});

it('flies to the place a link names', async () => {
  window.history.replaceState(null, '', `/?place=${LEEDS}`);
  render(<CityView />);
  await mapOptions();
  await vi.waitFor(() => expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ bounds: expect.any(Array) })), { timeout: 5000 });
  expect(city.fly).toHaveBeenCalledTimes(1);
});

it('shows the small areas in Glasgow too when asked', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(around([-4.25, 55.86], 12, true)));
  openMenu();
  fireEvent.click(within(menu()).getByLabelText('Risk by small area'));
  expect(await screen.findByLabelText('Council')).toHaveValue('S12000049');
  expect(window.location.search).toContain('areas=1');
  await vi.waitFor(() => expect(mapped()).toMatchObject({ elsewhere: false, uk: { council: 'S12000049' } }));
});

it('looks up to 20 years ahead, for a council and for an area, and says how far that was tested', async () => {
  render(<CityView />);
  const { onRegion, onPick } = await mapOptions();
  act(() => onRegion(overLeeds));
  const buttons = within(await screen.findByRole('group', { name: 'Years ahead' }));
  expect(buttons.getByRole('button', { name: 'This year' })).toHaveAttribute('aria-pressed', 'true');
  expect(asked('outlook-1')).toEqual(['/data/uk-risk/outlook-1/manifest.json']);

  const council = JSON.parse(readFileSync('public/data/uk-risk/outlook-1/councils.json', 'utf8'))[LEEDS].homes;
  const { areas } = JSON.parse(readFileSync(`public/data/uk-risk/outlook-1/england/${LEEDS}.json`, 'utf8'));
  const [area, [homes, buildings]] = Object.entries(areas)[0];
  fireEvent.click(buttons.getByRole('button', { name: '10 years ahead' }));
  await vi.waitFor(() => expect(screen.getByTestId('uk-figure')).toHaveTextContent(`${Math.round(council[1][3])}% of the areas in Leeds likely in the riskiest tenth of England in 2036/37`));
  expect(screen.getByText(/Forecasts this far ahead were tested on past years\./)).toBeInTheDocument();
  expect(window.location.search).toContain('ahead=10');
  await vi.waitFor(() => expect(mapped().uk).toMatchObject({ chance: 'homes_ahead_10', areas: expect.any(String) }), { timeout: 5000 });

  act(() => onPick({ kind: 'area', properties: { council: LEEDS, area, name: 'Here' }, wardId: null }));
  const card = await screen.findByRole('region', { name: WARD_OF[area] });
  await vi.waitFor(() => expect(card).toHaveTextContent(`In 2036/37, home fires${homes[1][3]}% chance to be in the riskiest tenth of England`));
  fireEvent.click(buttons.getByRole('button', { name: '20 years ahead' }));
  fireEvent.click(screen.getByRole('button', { name: 'Commercial buildings' }));
  expect(card).toHaveTextContent(`In 2046/47, commercial building fires${buildings[3][3]}% chance`);
  expect(screen.getAllByText(/small areas could be tested 15 years ahead at most/)).toHaveLength(2);

  fireEvent.click(buttons.getByRole('button', { name: 'This year' }));
  expect(card).not.toHaveTextContent('% chance');
  expect(window.location.search).not.toContain('ahead');
  await vi.waitFor(() => expect(mapped().uk.chance).toBeNull());
});

it('offers no years ahead that belong to another release', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('outlook-1/manifest') ? json({ release: 'another' }) : answer(url))));
  window.history.replaceState(null, '', `${GLASGOW}&ahead=10`);
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(overLeeds));
  expect(await screen.findByTestId('uk-figure')).toHaveTextContent('are in the riskiest');
  await vi.waitFor(() => expect(asked('outlook-1')).toHaveLength(1));
  expect(screen.queryByRole('group', { name: 'Years ahead' })).not.toBeInTheDocument();
});

it('goes from the years of the wards to 20 years ahead, and back', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(around([-4.25, 55.86], 12, true)));
  fireEvent.click(await screen.findByRole('button', { name: '5 to 20 years ahead' }));
  await vi.waitFor(() => expect(screen.getByTestId('uk-figure')).toHaveTextContent('tenth of Scotland in 2031/32'));
  fireEvent.click(screen.getByRole('button', { name: 'Back to the wards' }));
  expect(screen.getByLabelText('Ward')).toBeInTheDocument();
  expect(window.location.search).not.toMatch(/areas|ahead/);
});

it('draws the next 20 years of a council after the years that were counted, with a table', async () => {
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(overLeeds));
  await screen.findByRole('group', { name: 'Years ahead' });
  openMenu();
  const panel = within(menu()).getByText('The next 20 years in Leeds').closest('details');
  panel.open = true;
  fireEvent(panel, new Event('toggle'));
  const slider = await within(panel).findByRole('slider', { name: 'Year of the chart' });
  expect(slider).toHaveAttribute('aria-valuetext', expect.stringMatching(/^2046\/47, [\d,]+ home fires expected, likely [\d,]+ to [\d,]+$/));
  fireEvent.change(slider, { target: { value: 0 } });
  expect(within(panel).getByTestId('uk-ahead-year')).toHaveTextContent(/home fires counted\.$/);
  expect(within(panel).getAllByText('2046/47')).not.toHaveLength(0);
  expect(within(panel).getByText('15 (one test only)')).toBeInTheDocument();
});

it('says so when the scores cannot load, and tries again', async () => {
  let broken = true;
  vi.stubGlobal('fetch', vi.fn((url) => (broken && url.includes('scotland/councils') ? Promise.resolve({ ok: false, headers: new Headers() }) : answer(url))));
  render(<CityView />);
  const { onRegion } = await mapOptions();
  act(() => onRegion(overLeeds));
  expect(await screen.findByText('The UK risk scores could not load.')).toBeInTheDocument();
  broken = false;
  fireEvent.click(screen.getByRole('button', { name: 'Retry risk scores' }));
  expect(await screen.findByTestId('uk-figure')).toBeInTheDocument();
});

describe('the menu, by the three questions', () => {
  const groups = () => [...menu().querySelectorAll(':scope > .city-group')];
  const group = (name) => within(groups().find((item) => item.querySelector(':scope > h3').textContent === name));

  it('names its groups after the three questions, and then the map', async () => {
    render(<CityView />);
    await mapOptions();
    openMenu();
    expect(groups().map((item) => item.querySelector(':scope > h3').textContent))
      .toEqual(['Where are fires likely?', 'What is there?', 'Who comes, and how fast?', 'The map']);
  });

  it('keeps what Glasgow has under the question it answers', async () => {
    render(<CityView />);
    await mapOptions();
    openMenu();
    const likely = group('Where are fires likely?');
    expect(likely.getByLabelText('Risk by small area')).toBeInTheDocument();
    expect(likely.getByText('The riskiest hours')).toBeInTheDocument();
    expect(await likely.findByText('All 23 wards')).toBeInTheDocument();
    const there = group('What is there?');
    expect(there.getByLabelText('Key places and water')).toBeInTheDocument();
    expect(there.queryByLabelText('Hydrants and open water')).not.toBeInTheDocument();
    expect(there.getByText('Nearest to here')).toBeInTheDocument();
    const comes = group('Who comes, and how fast?');
    expect(comes.getByRole('button', { name: 'Start a fire, and watch the engines come' })).toBeInTheDocument();
    expect(comes.getByLabelText('How soon fire engines arrive')).toBeInTheDocument();
    expect(comes.getByLabelText('Fire stations and key sites')).toBeInTheDocument();
    expect(comes.queryByText('Who comes to my street?')).toBeNull();
    const map = group('The map');
    expect(map.getByLabelText('Moving traffic and people (simulated)')).toBeInTheDocument();
    expect(map.getByLabelText('Night mode')).toBeInTheDocument();
    expect(map.getByText('How to use the map')).toBeInTheDocument();
  });

  it('keeps what the rest of the UK has under the question it answers', async () => {
    render(<CityView />);
    const { onRegion, onReady } = await mapOptions();
    act(onReady);
    act(() => onRegion(overLeeds));
    await screen.findByTestId('uk-figure');
    openMenu();
    const likely = group('Where are fires likely?');
    expect(likely.getByText('How far to trust the scores')).toBeInTheDocument();
    expect(likely.getByLabelText('Burnt ground (Scotland)')).toBeInTheDocument();
    expect(group('What is there?').getByLabelText('Flood zones (Great Britain)')).toBeInTheDocument();
  });

  it('states the goal as the one heading of the page', async () => {
    render(<CityView />);
    await mapOptions();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fire Sight: where fires are likely, what is there, and who comes, for any place in the UK');
  });
});

describe('the opening view', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  it('is the whole UK by fire risk where the link names no place, and says what the colours are', async () => {
    render(<CityView />);
    const { camera, state } = await mapOptions();
    expect(camera).toEqual(WHOLE_UK);
    expect(state).toMatchObject({ elsewhere: true });
    expect(await screen.findByTestId('uk-figure')).toHaveTextContent('In darker councils more of the areas are in the riskiest tenth of their nation for home fires');
    expect(screen.getByText('Press a council, or search for a place, to see its numbers.')).toBeInTheDocument();
    expect(screen.getByText(/It does not say that a building will burn\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Council')).toHaveValue('');
    expect(screen.queryByRole('slider', { name: 'Financial year' })).not.toBeInTheDocument();
    await vi.waitFor(() => expect(mapped()).toMatchObject({ uk: { measure: 'homes', council: null } }));
  });

  it('describes a council chosen from the whole UK, and the commercial buildings when they are asked for', async () => {
    render(<CityView />);
    await mapOptions();
    fireEvent.click(await screen.findByRole('button', { name: 'Commercial buildings' }));
    expect(screen.getByTestId('uk-figure')).toHaveTextContent('for fires in commercial buildings');
    fireEvent.change(screen.getByLabelText('Council'), { target: { value: LEEDS } });
    expect(screen.getByTestId('uk-figure')).toHaveTextContent(/^\d+% of the areas in .+ are in the riskiest tenth of England$/);
    expect(screen.getByLabelText('Council')).toHaveValue(LEEDS);
  });

  it('describes the council in the middle again once the map is closer than a whole nation', async () => {
    render(<CityView />);
    const { onRegion } = await mapOptions();
    await screen.findByText(/more of the areas are/);
    act(() => onRegion(overLeeds));
    expect(await screen.findByLabelText('Council')).toHaveValue(LEEDS);
  });

  it('says over the sea and abroad that no council is there, and lets the reader choose one', async () => {
    render(<CityView />);
    const { onRegion } = await mapOptions();
    await screen.findByText(/more of the areas are/);
    act(() => onRegion(around([-6.26, 53.35], 10)));
    expect(screen.queryByText('Loading the UK…')).toBeNull();
    expect(screen.getByTestId('uk-figure')).toHaveTextContent('No council lies in the middle of the map.');
    fireEvent.change(screen.getByLabelText('Council'), { target: { value: LEEDS } });
    expect(window.location.search).toContain(`place=${LEEDS}`);
  });

  it('offers no list of what is nearest, and no hours of one nation, until a place is in view', async () => {
    render(<CityView />);
    const { onReady, onRegion } = await mapOptions();
    act(onReady);
    await screen.findByText(/more of the areas are/);
    openMenu();
    expect(within(menu()).queryByText('The riskiest hours')).toBeNull();
    expect(within(menu()).getByText(/^Choose a council/)).toBeVisible();
    await vi.waitFor(() => expect(within(menu()).getByText(/^Zoom in to a place/)).toBeVisible());
    expect(within(menu()).queryByText('Nearest to here')).toBeNull();
    act(() => onRegion(overLeeds));
    expect(await within(menu()).findByText('The riskiest hours')).toBeVisible();
    expect(within(menu()).getByText('Nearest to here')).toBeVisible();
    expect(within(menu()).queryByText(/^Zoom in to a place/)).toBeNull();
  });

  it('says nothing of the flood map of Glasgow, which is not shown here, when that does not load', async () => {
    fetch.mockImplementation(async (url) => (url.endsWith('floods.json') ? { ok: false, headers: new Headers() } : answer(url)));
    render(<CityView />);
    const { onRegion } = await mapOptions();
    await screen.findByText(/more of the areas are/);
    expect(screen.queryByText(/The flood map could not load/)).toBeNull();
    act(() => onRegion(around([-4.25, 55.86], 10, true)));
    expect(await screen.findByText(/The flood map could not load/)).toBeInTheDocument();
  });

  it.each(['?year=2020', '?flood=river-high', '?areas=1'])('is still Glasgow from a link made over Glasgow, %s', async (link) => {
    window.history.replaceState(null, '', `/${link}`);
    render(<CityView />);
    const { camera, state } = await mapOptions();
    expect(camera).toEqual(WHOLE_CITY);
    expect(state).toMatchObject({ elsewhere: false });
  });

  it('returns to the whole UK on Back to the bare address', async () => {
    render(<CityView />);
    const { camera, onCamera, onRegion } = await mapOptions();
    act(() => onRegion(overLeeds));
    act(() => onCamera('53.80100,-1.54900,11.00,0,0'));
    await go('/');
    expect(city.fly).toHaveBeenLastCalledWith(camera);
    await vi.waitFor(() => expect(spoken()).toBe('Showing the whole UK.'));
  });

  it('fits the whole UK again once its panel has its words, which make it higher', async () => {
    render(<CityView />);
    await mapOptions();
    await screen.findByText(/more of the areas are/);
    await vi.waitFor(() => expect(city.fitOpening).toHaveBeenCalled());
  });

  it('fits the whole UK again whenever the pieces over the map change their size', async () => {
    const watching = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(changed) { this.changed = changed; }
      observe(element) { watching.push({ element, changed: this.changed }); }
      disconnect() {}
    });
    try {
      render(<CityView />);
      await mapOptions();
      await screen.findByText(/more of the areas are/);
      await vi.waitFor(() => expect(watching.at(-1)?.element).toBe(document.getElementById('city-controls')));
      city.fitOpening.mockClear();
      act(() => watching.at(-1).changed());
      expect(city.fitOpening).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('frames under the bar of questions, which lies over the top of the map', async () => {
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
    const boxes = { 'city-map': box(0, 0, 1440, 900), 'city-drop': box(16, 584, 248, 296), 'uk-strip': box(278, 760, 688, 120), 'city-questions': box(16, 68, 709, 44) };
    const measured = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measure() {
      return boxes[Object.keys(boxes).find((name) => this.classList.contains(name))] ?? box(0, 0, 0, 0);
    });
    try {
      render(<CityView />);
      const { room } = await mapOptions();
      await screen.findByText(/more of the areas are/);
      expect(room()).toEqual({ top: 128, right: 24, bottom: 156, left: 280 });
    } finally {
      measured.mockRestore();
    }
  });

  it('frames a chosen council again on Forward, also where its entry has no camera yet', async () => {
    render(<CityView />);
    const { camera } = await mapOptions();
    fireEvent.change(await screen.findByLabelText('Council'), { target: { value: LEEDS } });
    const [leeds] = city.fly.mock.calls.at(-1);
    expect(leeds).not.toEqual(camera);
    await go('/');
    expect(city.fly).toHaveBeenLastCalledWith(camera);
    await go(`/?place=${LEEDS}`);
    expect(city.fly).toHaveBeenLastCalledWith(leeds);
  });
});

describe('the three questions on the first screen', () => {
  const questions = () => within(screen.getByRole('navigation', { name: 'For any place in the UK' }));
  const asked = () => questions().getAllByRole('button').map((button) => button.textContent);

  it('asks them over the map, outside the menu, under a line that says where they hold', async () => {
    render(<CityView />);
    await mapOptions();
    expect(asked()).toEqual(['Where are fires likely?', 'What is there?', 'Who comes, and how fast?']);
    expect(questions().getByText('For any place in the UK')).toBeVisible();
    expect(menu().contains(screen.getByRole('navigation', { name: 'For any place in the UK' }))).toBe(false);
  });

  it('slides a question that the keyboard reaches into view, since the bar is cut short on a narrow screen', async () => {
    const slide = vi.fn();
    Element.prototype.scrollIntoView = slide;
    try {
      render(<CityView />);
      await mapOptions();
      const last = questions().getByRole('button', { name: 'Who comes, and how fast?' });
      fireEvent.focus(last);
      expect(slide.mock.contexts).toEqual([last]);
      expect(slide).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it('opens the menu at the question that is pressed, and puts the keyboard on its heading', async () => {
    render(<CityView />);
    await mapOptions();
    fireEvent.click(questions().getByRole('button', { name: 'Who comes, and how fast?' }));
    expect(menu()).toBeVisible();
    const heading = within(menu()).getByRole('heading', { name: 'Who comes, and how fast?' });
    await vi.waitFor(() => expect(heading).toHaveFocus());
    fireEvent.click(questions().getByRole('button', { name: 'What is there?' }));
    await vi.waitFor(() => expect(within(menu()).getByRole('heading', { name: 'What is there?' })).toHaveFocus());
    expect(menu()).toBeVisible();
  });

  it('shows the map of the question that is pressed, and says which one it is', async () => {
    render(<CityView />);
    await mapOptions();
    const button = (name) => questions().getByRole('button', { name });
    expect(button('Where are fires likely?')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button('Who comes, and how fast?'));
    expect(window.location.search).toContain('reach=');
    expect(button('Who comes, and how fast?')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Where are fires likely?')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button('Where are fires likely?'));
    expect(window.location.search).not.toContain('reach=');
    fireEvent.click(button('What is there?'));
    expect(window.location.search).toContain('essentials=1');
    expect(window.location.search).toContain('water=1');
  });

  it('leaves the filter of the key places as it was set', async () => {
    window.history.replaceState(null, '', `${GLASGOW}&water=1`);
    render(<CityView />);
    await mapOptions();
    fireEvent.click(questions().getByRole('button', { name: 'What is there?' }));
    expect(window.location.search).not.toContain('essentials');
  });

  it('gives its row to a card on a phone, where the card stands over the map, and takes it back', async () => {
    narrow(COMPACT);
    render(<CityView />);
    const { onPick } = await mapOptions();
    act(() => onPick({ kind: 'block', properties: block, look, wardId: null }));
    expect(screen.queryByRole('navigation', { name: 'For any place in the UK' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(asked()).toHaveLength(3);
  });

  it('stays beside a card on a wide screen', async () => {
    render(<CityView />);
    const { onPick } = await mapOptions();
    act(() => onPick({ kind: 'block', properties: block, look, wardId: null }));
    expect(asked()).toHaveLength(3);
  });

  it('asks only what can be answered where the map cannot be shown', async () => {
    hasWebGL2.mockReturnValue(false);
    render(<CityView />);
    await screen.findByRole('slider');
    expect(asked()).toEqual(['Where are fires likely?', 'What is there?']);
  });
});

describe('the search on the first screen', () => {
  const find = (value) => fireEvent.change(screen.getByRole('searchbox', { name: 'Find a postcode, town or street' }), { target: { value } });

  it('stands over the map, outside the menu', async () => {
    render(<CityView />);
    await mapOptions();
    expect(menu().contains(screen.getByRole('search'))).toBe(false);
    expect(menu()).not.toBeVisible();
  });

  it('moves the map to a city found by name, and says so', async () => {
    render(<CityView />);
    await mapOptions();
    find('leeds');
    fireEvent.click(screen.getByRole('button', { name: 'Leeds' }));
    expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-1.5479, 53.7974], zoom: 11.8 }));
    await vi.waitFor(() => expect(spoken()).toBe('Moved the map to Leeds.'));
  });

  it.each([['/', null], ['/?ward=S13002975&at=55.85000,-4.22000,12.80,45,0', 'S13002975']])('goes Back from a city to the view it was chosen from, %s', async (link, ward) => {
    window.history.replaceState(null, '', link);
    render(<CityView />);
    const { camera, onCamera } = await mapOptions();
    find('leeds');
    fireEvent.click(screen.getByRole('button', { name: 'Leeds' }));
    expect(window.location.search).toContain('at=53.79740,-1.54790,11.80');
    act(() => onCamera('53.79740,-1.54790,11.80,20,0'));
    await act(async () => {
      const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
      window.history.back();
      await popped;
    });
    expect(window.location.pathname + window.location.search).toBe(link);
    expect(city.fly).toHaveBeenLastCalledWith(ward ? { ...camera, offset: [0, 0] } : camera);
    if (ward) expect(await screen.findByLabelText('Ward')).toHaveValue(ward);
  });

  it('shows a council found by name, and keeps it in the address', async () => {
    render(<CityView />);
    const { onReady } = await mapOptions();
    act(onReady);
    find('powys');
    fireEvent.click(await screen.findByRole('button', { name: 'Powys' }));
    expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ bounds: expect.any(Array) }));
    expect(window.location.search).toContain('place=W06000023');
    await vi.waitFor(() => expect(spoken()).toBe('Showing Powys on the map.'));
  });

  it('shows a ward of Glasgow found by name, and chooses it', async () => {
    render(<CityView />);
    await mapOptions();
    find('calton');
    fireEvent.click(screen.getByRole('button', { name: 'Calton' }));
    expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ bounds: boundsOf('S13002975') }));
    expect(screen.getByLabelText('Ward')).toHaveValue('S13002975');
    await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));
  });

  it('shows a street of Glasgow found by name, with who comes to it', async () => {
    render(<CityView />);
    await mapOptions();
    expect(asked('city3d/arrivals.json')).toEqual([]);
    find('sauchiehall');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Sauchiehall Street' }, { timeout: 5000 }))[0]);
    expect(city.fly).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 15 }));
    expect(await screen.findByRole('heading', { name: 'Sauchiehall Street' })).toBeInTheDocument();
    await vi.waitFor(() => expect(spoken()).toBe('Showing Sauchiehall Street on the map. Its card is open.'));
  });

  it('shows a postcode with the small area around it, and goes Back to the view before', async () => {
    render(<CityView />);
    const { onReady, onRegion } = await mapOptions();
    act(onReady);
    find('ls2 9jt');
    fireEvent.click(await screen.findByRole('button', { name: 'LS2 9JT' }, { timeout: 5000 }));
    const { center, zoom } = city.fly.mock.lastCall[0];
    expect([center[0].toFixed(2), center[1].toFixed(2), zoom]).toEqual(['-1.55', '53.81', 15]);
    act(() => onRegion({ ...overLeeds, zoom: 15 }));
    expect(screen.getByRole('heading', { name: 'LS2 9JT' })).toBeInTheDocument();
    expect(await screen.findByText(/^Postcode in .+, Leeds$/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(fetch.mock.calls.flat().filter((url) => /9JT/i.test(url))).toEqual([]);
    await vi.waitFor(() => expect(spoken()).toBe('Showing LS2 9JT on the map. Its card is open.'));
    await act(async () => {
      const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
      window.history.back();
      await popped;
    });
    expect(screen.queryByRole('heading', { name: 'LS2 9JT' })).toBeNull();
  });

  it('tells about the small area that a postcode belongs to, also where the simple outline on the map has it in the next one', async () => {
    render(<CityView />);
    const { onRegion } = await mapOptions();
    find('ls6 4dj');
    fireEvent.click(await screen.findByRole('button', { name: 'LS6 4DJ' }, { timeout: 5000 }));
    act(() => onRegion({ ...overLeeds, zoom: 15 }));
    await vi.waitFor(() => expect(mapped().uk.area).toBe('E01011692'), { timeout: 5000 });
  });

  it('shows a town found by name', async () => {
    render(<CityView />);
    await mapOptions();
    find('skipton');
    fireEvent.click(await screen.findByRole('button', { name: 'Skipton' }));
    const [[west, south], [east, north]] = city.fly.mock.lastCall[0].bounds;
    expect(west < -2.01 && east > -2.03 && south < 53.96 && north > 53.96).toBe(true);
    await vi.waitFor(() => expect(spoken()).toBe('Moved the map to Skipton.'));
  });

  it('gives the keyboard to the map once it shows what was found, which also puts a phone keyboard away', async () => {
    render(<CityView />);
    await mapOptions();
    const canvas = Object.assign(document.createElement('canvas'), { tabIndex: 0 });
    document.querySelector('.city-map').append(canvas);
    find('leeds');
    fireEvent.click(screen.getByRole('button', { name: 'Leeds' }));
    expect(canvas).toHaveFocus();
    find('sauchiehall');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Sauchiehall Street' }, { timeout: 5000 }))[0]);
    expect(canvas).toHaveFocus();
  });

  it('offers nothing to press until there is a map to show it on', async () => {
    createCityMap.mockReturnValue(new Promise(() => {}));
    render(<CityView />);
    await mapOptions();
    find('leeds');
    expect(screen.getByRole('button', { name: 'Leeds' })).toBeDisabled();
  });

  it('is not offered where the map cannot be shown', async () => {
    hasWebGL2.mockReturnValue(false);
    render(<CityView />);
    await screen.findByRole('slider');
    expect(screen.queryByRole('search')).toBeNull();
  });
});

describe('moving traffic and people', () => {
  const mapped = () => city.update.mock.calls.at(-1)?.[0].moving;

  it('loads nothing and shows no hour until one of them is switched on', async () => {
    render(<CityView />);
    await mapOptions();
    openMenu();
    expect(fetch.mock.calls.flat().filter((url) => /traffic\.json|city3d\/people\.json|moving\/(index|cars|people)|api\.glasgow/.test(url))).toEqual([]);
    expect(screen.queryByRole('slider', { name: 'Hour' })).not.toBeInTheDocument();
  });

  it('puts both on the map at the chosen hour, says that they are simulated, and asks the council nothing', async () => {
    window.history.replaceState(null, '', `${GLASGOW}&hour=8&day=weekday`);
    render(<CityView />);
    await mapOptions();
    openMenu();
    const both = screen.getByRole('checkbox', { name: 'Moving traffic and people (simulated)' });
    fireEvent.click(both);
    expect(window.location.search).toContain('traffic=1');
    expect(window.location.search).toContain('people=1');
    await vi.waitFor(() => expect(mapped()).toMatchObject({ cars: [{ kind: 'cars' }], people: [{ kind: 'people' }], hour: 8, day: 'weekday' }));
    expect(screen.getByText(/A simulated typical day, not live/)).toBeInTheDocument();
    expect(fetch.mock.calls.flat().filter((url) => /api\.glasgow/.test(url))).toEqual([]);
    fireEvent.change(screen.getByRole('slider', { name: 'Hour' }), { target: { value: '3' } });
    await vi.waitFor(() => expect(mapped().hour).toBe(3));
    fireEvent.click(both);
    await vi.waitFor(() => expect(mapped()).toBeNull());
    expect(screen.queryByRole('slider', { name: 'Hour' })).not.toBeInTheDocument();
  });

  it('starts the map with the traffic of a link of before that has it alone, and switches all of it off at once', async () => {
    window.history.replaceState(null, '', `${GLASGOW}&traffic=1`);
    render(<CityView />);
    const { state } = await mapOptions();
    expect(state.moving).toMatchObject({ cars: [{ kind: 'cars' }], people: null });
    openMenu();
    const both = screen.getByRole('checkbox', { name: 'Moving traffic and people (simulated)' });
    expect(both).toBeChecked();
    fireEvent.click(both);
    await vi.waitFor(() => expect(mapped()).toBeNull());
    expect(window.location.search).not.toMatch(/traffic|people/);
  });

  it('offers Retry when the traffic does not load', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (/traffic\.json/.test(url) ? { ok: false, headers: new Headers() } : answer(url))));
    window.history.replaceState(null, '', `${GLASGOW}&traffic=1`);
    render(<CityView />);
    await mapOptions();
    openMenu();
    expect(await screen.findByText('The moving traffic could not load.')).toBeInTheDocument();
    vi.stubGlobal('fetch', vi.fn(answer));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(mapped()).toMatchObject({ cars: [{ kind: 'cars' }] }));
  });

  it('asks again by itself when the traffic cannot be reached', async () => {
    let asked = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (/traffic\.json/.test(url) && (asked += 1) === 1) throw new TypeError('Failed to fetch');
      return answer(url);
    }));
    window.history.replaceState(null, '', `${GLASGOW}&traffic=1`);
    render(<CityView />);
    await mapOptions();
    await vi.waitFor(() => expect(mapped()).toMatchObject({ cars: [{ kind: 'cars' }] }), { timeout: 4000 });
    expect(asked).toBe(2);
  });
});

describe('the bottom bar of a phone', () => {
  const tabs = () => within(screen.getByRole('navigation', { name: 'For any place in the UK' }));
  const tab = (name) => tabs().getByRole('button', { name });
  const listed = (list) => within(list).getAllByRole('option').map((option) => option.textContent);
  beforeEach(() => narrow(COMPACT, BAR));

  it('has the three questions as tabs with short names, and the menu as the fourth', async () => {
    render(<CityView />);
    await mapOptions();
    expect(tabs().getAllByRole('button').map((button) => button.textContent)).toEqual(['Fire risk', 'What’s there', 'Engines']);
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveClass('city-tab');
    expect(screen.queryByRole('button', { name: 'Where are fires likely?' })).toBeNull();
  });

  it('shows how soon fire engines arrive with Engines, and the fire risk again with Fire risk', async () => {
    render(<CityView />);
    await mapOptions();
    expect(tab('Fire risk')).toHaveAttribute('aria-pressed', 'true');
    expect(tab('Engines')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(tab('Engines'));
    expect(window.location.search).toContain('reach=now-first');
    expect(tab('Engines')).toHaveAttribute('aria-pressed', 'true');
    expect(tab('Fire risk')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(tab('Fire risk'));
    expect(window.location.search).not.toContain('reach=');
    expect(menu()).not.toBeVisible();
  });

  it('shows the arrival times in Glasgow also where the map holds the risk by small area', async () => {
    window.history.replaceState(null, '', `${GLASGOW}&areas=1`);
    render(<CityView />);
    await mapOptions();
    fireEvent.click(tab('Engines'));
    expect(await screen.findByRole('region', { name: 'How soon fire engines arrive' })).toBeInTheDocument();
    expect(await screen.findByTestId('reach-figure', {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(tab('Fire risk'));
    expect(screen.getByRole('region', { name: 'Risk of fire by area' })).toBeInTheDocument();
  });

  it('opens the menu at its beginning with its own tab, whatever was read in it before', async () => {
    render(<CityView />);
    await mapOptions();
    fireEvent.click(tab('What’s there'));
    const panel = document.querySelector('.city-panels-scroll');
    panel.scrollTop = 300;
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(panel.scrollTop).toBe(0);
    panel.scrollTop = 300;
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(panel.scrollTop).toBe(0);
  });

  it('opens the menu at what is there, which has no one map of its own', async () => {
    render(<CityView />);
    await mapOptions();
    fireEvent.click(tab('What’s there'));
    expect(menu()).toBeVisible();
    await vi.waitFor(() => expect(within(menu()).getByRole('heading', { name: 'What is there?' })).toHaveFocus());
  });

  it('keeps its tabs while a card stands over the map, since they take no row from it', async () => {
    render(<CityView />);
    const { onPick } = await mapOptions();
    act(() => onPick({ kind: 'block', properties: block, look, wardId: null }));
    expect(tabs().getAllByRole('button')).toHaveLength(3);
  });

  it('holds the choices of the risk map in the card, as two lists', async () => {
    render(<CityView />);
    const { onRegion } = await mapOptions();
    act(() => onRegion(overLeeds));
    const fires = await screen.findByRole('combobox', { name: 'Fires in' });
    expect(fires.closest('.city-drop')).not.toBeNull();
    expect(listed(fires)).toEqual(['Homes', 'Commercial buildings']);
    expect(screen.queryByRole('group', { name: 'Fires in' })).toBeNull();
    fireEvent.change(fires, { target: { value: 'buildings' } });
    expect(window.location.search).toContain('risk=buildings');
    const ahead = await screen.findByRole('combobox', { name: 'Years ahead' });
    expect(listed(ahead)).toEqual(['This year', '+5 years', '+10 years', '+15 years', '+20 years']);
    fireEvent.change(ahead, { target: { value: '10' } });
    expect(window.location.search).toContain('ahead=10');
    fireEvent.change(ahead, { target: { value: '' } });
    expect(window.location.search).not.toContain('ahead=');
  });

  it('holds the engine, the stations and the hour of the arrival times in the card', async () => {
    window.history.replaceState(null, '', `${GLASGOW}&reach=now-first`);
    render(<CityView />);
    await mapOptions();
    const engine = await screen.findByRole('combobox', { name: 'Which engine' });
    expect(engine.closest('.city-drop')).not.toBeNull();
    expect(listed(engine)).toEqual(['First engine', 'Second engine']);
    fireEvent.change(engine, { target: { value: 'second' } });
    expect(window.location.search).toContain('reach=now-second');
    fireEvent.change(screen.getByRole('combobox', { name: 'Which stations' }), { target: { value: 'after' } });
    expect(window.location.search).toContain('reach=after-second');
    expect(screen.getByRole('slider', { name: 'Hour' }).closest('.city-drop')).not.toBeNull();
    const day = screen.getByRole('combobox', { name: 'Kind of day' });
    expect(listed(day)).toEqual(['Weekday', 'Weekend']);
    fireEvent.change(day, { target: { value: 'weekend' } });
    expect(screen.getByRole('slider', { name: 'Hour' })).toHaveAttribute('aria-valuetext', expect.stringContaining('weekend'));
  });

  it('frames between the search and the card, which has no strip under it', async () => {
    window.history.replaceState(null, '', '/');
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
    const boxes = { 'city-map': box(0, 0, 384, 629), 'city-drop': box(10, 380, 364, 171), 'city-brand': box(10, 10, 364, 44) };
    const measured = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measure() {
      return boxes[Object.keys(boxes).find((name) => this.classList.contains(name))] ?? box(0, 0, 0, 0);
    });
    try {
      render(<CityView />);
      const { room } = await mapOptions();
      await screen.findByText(/more of the areas are/);
      expect(room()).toEqual({ top: 72, right: 24, bottom: 265, left: 24 });
    } finally {
      measured.mockRestore();
    }
  });
});
