import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getForecastBand } from '../../forecastBands';
import CityView from './CityView';
import { createCityMap } from './cityMap';
import { wardTextFixture } from './testData';
import { hasWebGL2 } from './webgl';

vi.mock('./cityMap', () => ({ createCityMap: vi.fn() }));
vi.mock('./webgl', () => ({ hasWebGL2: vi.fn() }));
// The flood panel is replaced so that this checks only what the view hands it.
vi.mock('./flood/FloodPanel', () => ({
  default: ({ onShow }) => (
    <button type="button" disabled={!onShow} onClick={() => onShow({ uid: 'NS56NE_2', lon: -4.2455, lat: 55.8583 })}>
      Flood list item
    </button>
  ),
}));

const DATA = 'public/data/city3d';
const json = (body) => ({ ok: true, json: async () => body, headers: new Headers() });
const city = { map: {}, fly: vi.fn(), update: vi.fn(), setPicked: vi.fn(), remove: vi.fn(), retryStreets: vi.fn() };
const answer = async (url) => {
  const file = /^\/data\/city3d\/((?:sources\/)?[\w-]+\.(?:geo)?json)$/.exec(url)?.[1];
  if (file) return json(JSON.parse(readFileSync(`${DATA}/${file}`, 'utf8')));
  if (url.startsWith('/data/city3d/wards/')) return json(wardTextFixture);
  return { ok: false, headers: new Headers() };
};

beforeEach(() => {
  window.history.replaceState(null, '', '/?view=3d');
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

async function mapOptions() {
  await vi.waitFor(() => expect(createCityMap).toHaveBeenCalled());
  // Lets the view take the map it was handed.
  await act(async () => {});
  return createCityMap.mock.calls[0][0];
}

it('opens on the latest recorded year and marks forecast years as forecasts', async () => {
  render(<CityView />);
  const slider = await screen.findByRole('slider', { name: 'Financial year' });
  expect(slider).toHaveAttribute('aria-valuetext', 'FY 2025/26, 25 dwelling fires, observed');
  expect(screen.queryByText(/No uncertainty range is published for this forecast/)).not.toBeInTheDocument();
  await mapOptions();

  fireEvent.change(slider, { target: { value: '17' } });
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('dwelling fires forecast for FY 2026/27');
  expect(screen.getByText(/No uncertainty range is published for this forecast/)).toBeInTheDocument();
  expect(window.location.search).toContain('year=2026');
  await vi.waitFor(() => expect(city.update).toHaveBeenLastCalledWith(
    expect.objectContaining({ year: { year: '2026/2027', forecast: true } })));
});

it('opens on a still camera', async () => {
  render(<CityView />);
  expect((await mapOptions()).camera).toEqual({ center: [-4.2508, 55.8606], zoom: 15, pitch: 60, bearing: -24 });
});

it('reproduces the view in the URL and falls back quietly on unknown ids', async () => {
  window.history.replaceState(null, '', '/?view=3d&ward=S13002975&year=2027&at=55.87,-4.3,14,45,10');
  render(<CityView />);
  expect(await screen.findByLabelText('Ward')).toHaveValue('S13002975');
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('forecast for FY 2027/28');
  expect((await mapOptions()).camera).toEqual({ center: [-4.3, 55.87], zoom: 14, pitch: 45, bearing: 10 });
});

const framed = expect.objectContaining({ bounds: expect.any(Array), pitch: 45, bearing: 0 });
const boundsOf = (id) => {
  const { geometry } = JSON.parse(readFileSync(`${DATA}/wards.geojson`, 'utf8'))
    .features.find(({ properties }) => properties.ward_id === id);
  const points = (geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()).flat();
  return [0, 1].map((end) => [0, 1].map((axis) => Math[end ? 'max' : 'min'](...points.map((point) => point[axis]))));
};
const spoken = () => document.querySelector('[role="status"][aria-atomic="true"]').textContent;

it('opens a link with a ward and no camera on that ward, and says so once', async () => {
  window.history.replaceState(null, '', '/?view=3d&ward=S13002975');
  render(<CityView />);
  const { camera, onReady } = await mapOptions();
  expect(camera).toEqual(framed);
  expect(camera.bounds).toEqual(boundsOf('S13002975'));
  await act(async () => onReady());
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));
  expect(city.fly).not.toHaveBeenCalled();
});

it('does not say that the map shows the linked ward once another was chosen before it was ready', async () => {
  window.history.replaceState(null, '', '/?view=3d&ward=S13002985');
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
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Show on map: NS56NE_1' })).toBeEnabled());

  fireEvent.change(select, { target: { value: 'S13002975' } });
  expect(city.fly).toHaveBeenCalledTimes(1);
  expect(city.fly.mock.calls[0][0].bounds).toEqual(boundsOf('S13002975'));
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));

  act(() => onPick({ kind: 'ward', properties: {}, wardId: 'S13002973' }));
  expect(city.fly).toHaveBeenCalledTimes(1);

  act(() => {
    window.history.replaceState(null, '', '/?view=3d&ward=S13002975');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(city.fly).toHaveBeenCalledTimes(2);
  expect(city.fly.mock.calls[1][0].bounds).toEqual(boundsOf('S13002975'));
  // Back to an entry with a camera and no ward: its own camera wins, as in a link.
  act(() => {
    window.history.replaceState(null, '', '/?view=3d&at=55.87000,-4.30000,14.00,45,10');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(city.fly.mock.calls[2][0]).toEqual({ center: [-4.3, 55.87], zoom: 14, pitch: 45, bearing: 10 });
  await vi.waitFor(() => expect(spoken()).toBe('Showing that view again.'));
  expect(window.location.search).toBe('?view=3d&at=55.87000,-4.30000,14.00,45,10');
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

it.each(['?view=3d', '?view=3d&at=55.84685,-4.21638,14.00,45,0'])('goes Back to the default ward chosen in the table from %s, and then to that view', async (link) => {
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
  expect(city.fly).toHaveBeenLastCalledWith(camera);
  expect(window.location.search).toBe(link);
});

it('adds no history entry for a pick of the default ward where the link names no ward', async () => {
  const push = vi.spyOn(window.history, 'pushState');
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  act(() => onPick({ kind: 'ward', properties: {}, wardId: 'S13002976' }));
  expect(push).not.toHaveBeenCalled();
  expect(window.location.search).toBe('?view=3d');
  push.mockRestore();
});

it('returns to the opening camera on Back to the page as it opened, and leaves that link as it was', async () => {
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  const { camera, onCamera } = await mapOptions();
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Show on map: NS56NE_1' })).toBeEnabled());
  fireEvent.change(select, { target: { value: 'S13002975' } });
  act(() => onCamera('55.85000,-4.22000,12.80,45,0'));
  act(() => {
    window.history.replaceState(null, '', '/?view=3d');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(city.fly).toHaveBeenLastCalledWith(camera);
  await vi.waitFor(() => expect(spoken()).toBe('Showing the opening view.'));
  act(() => onCamera('55.86060,-4.25080,15.00,60,-24'));
  expect(window.location.search).toBe('?view=3d');
  act(() => onCamera('55.87000,-4.25080,15.00,60,-24'));
  expect(window.location.search).toBe('?view=3d&at=55.87000,-4.25080,15.00,60,-24');
});

it('frames a ward chosen from the table', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  await mapOptions();
  fireEvent.click(screen.getByRole('button', { name: 'Calton', hidden: true }));
  await vi.waitFor(() => expect(city.fly).toHaveBeenCalledWith(framed));
});

it('ignores a ward and year that do not exist', async () => {
  window.history.replaceState(null, '', '/?view=3d&ward=S99999999&year=abc');
  render(<CityView />);
  expect(await screen.findByLabelText('Ward')).toHaveValue('S13002976');
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('observed in FY 2025/26');
});

it('shows a picked block, follows its ward and says when a height is estimated', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  const properties = { uid: 'NS56NE_1', height: 32.8, highest: 82.4, estimated: false };
  act(() => onPick({ kind: 'block', properties, wardId: 'S13002975' }));
  expect(screen.getByRole('heading', { name: '32.8 m average height' })).toBeInTheDocument();
  expect(screen.getByLabelText('Ward')).toHaveValue('S13002975');
  act(() => onPick({ kind: 'block', properties: { ...properties, estimated: true }, wardId: null }));
  expect(screen.getByText(/Estimated: this building has no measured height/)).toBeInTheDocument();
});

it('flies to a listed block and marks it', async () => {
  render(<CityView />);
  await mapOptions();
  fireEvent.click(await screen.findByRole('button', { name: 'Show on map: NS56NE_1' }));
  await vi.waitFor(() => expect(city.setPicked).toHaveBeenCalledWith('NS56NE_1'));
  expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ center: [-4.2578, 55.8622] }));
});

it('lets the flood panel move the map to a listed block', async () => {
  render(<CityView />);
  await mapOptions();
  const item = await screen.findByRole('button', { name: 'Flood list item' });
  await vi.waitFor(() => expect(item).toBeEnabled());
  fireEvent.click(item);
  await vi.waitFor(() => expect(city.setPicked).toHaveBeenCalledWith('NS56NE_2'));
  expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ center: [-4.2455, 55.8583] }));
});

it('keys the map while a flood scenario is on, and not while floods are off', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  render(<CityView />);
  const key = await screen.findByRole('group', { name: 'Flood map key' });
  expect(key).toHaveTextContent("SEPA's map shows: River flooding, high likelihood");
  // On the map it would cover the fires legend and push an opened card down.
  expect(key.closest('.city-stage')).toBeNull();
  expect(key.previousElementSibling).toHaveClass('city-stage');
  act(() => {
    window.history.replaceState(null, '', '/?view=3d');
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

it('puts the failure notices at the top of the side column, not over the map', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('buildings'));
  const notice = screen.getByText(/Some 3D buildings could not load/);
  expect(notice.closest('.city-stage')).toBeNull();
  expect(notice.closest('aside').firstElementChild).toContainElement(notice);
});

it('keeps every panel working without WebGL2 and never creates the map', async () => {
  hasWebGL2.mockReturnValue(false);
  render(<CityView />);
  expect(screen.getByRole('heading', { name: '3D is not available in this browser' })).toBeInTheDocument();
  const slider = await screen.findByRole('slider');
  fireEvent.change(slider, { target: { value: '0' } });
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('observed in FY 2009/10');
  expect(await screen.findByTestId('block-count')).toHaveTextContent('870');
  expect(screen.getByRole('button', { name: 'Flood list item' })).toBeDisabled();
  expect(createCityMap).not.toHaveBeenCalled();
  // There is no map, so nothing to say about moving it.
  expect(screen.queryByRole('heading', { name: 'Using the map' })).not.toBeInTheDocument();
});

it('shows the fallback when the map cannot start', async () => {
  createCityMap.mockRejectedValue(new Error('no context'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  render(<CityView />);
  expect(await screen.findByRole('heading', { name: 'The 3D map could not start' })).toBeInTheDocument();
  expect(screen.getByRole('slider')).toBeInTheDocument();
});

it('says so when the traffic feed is down and leaves the toggle on', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  fireEvent.click(screen.getByLabelText('Live traffic'));
  // The feed is asked a second time, after a pause, before the message shows.
  expect(await screen.findByText(/feed is not available right now/, {}, { timeout: 4_000 })).toBeInTheDocument();
  expect(screen.getByLabelText('Live traffic')).toBeChecked();
  expect(window.location.search).toContain('traffic=1');
});

// A council feed with one detector for each flow given, and the pick the map would report for detector A.
function councilFeed(flows) {
  const rows = Object.entries(flows);
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (!url.startsWith('https://api.glasgow.gov.uk/')) return answer(url);
    const body = url.endsWith('sites')
      ? rows.map(([siteId]) => ({ siteId, from: { description: `${siteId} Road`, long: '-4.25', lat: '55.86' } }))
      : rows.map(([groupKey, value]) => ({ groupKey, time: '2026-12-22T19:05:11', measurements: { flow: [{ value }] } }));
    return { ok: true, text: async () => JSON.stringify(body) };
  }));
}
const detectorPick = { kind: 'detector', properties: { id: 'A', name: 'A Road', flow: 5, time: '2026-12-22T19:05:11' }, wardId: null };

async function pickDetector() {
  councilFeed({ A: 5, B: 1 });
  window.history.replaceState(null, '', '/?view=3d&traffic=1');
  render(<CityView />);
  const { onPick } = await mapOptions();
  await screen.findByRole('button', { name: 'Load new readings' });
  act(() => onPick(detectorPick));
  expect(screen.getByRole('heading', { name: 'Traffic flow 5' })).toBeInTheDocument();
}
const detectorCard = () => screen.queryByRole('heading', { name: /^Traffic flow/ });

it('shows the new reading on a picked detector after new readings load', async () => {
  await pickDetector();
  councilFeed({ A: 9, B: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Load new readings' }));
  expect(await screen.findByRole('heading', { name: 'Traffic flow 9' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Traffic flow 5' })).not.toBeInTheDocument();
});

it('drops a detector pick that new readings no longer hold, also if the detector comes back', async () => {
  await pickDetector();
  councilFeed({ B: 2 });
  fireEvent.click(screen.getByRole('button', { name: 'Load new readings' }));
  await vi.waitFor(() => expect(detectorCard()).not.toBeInTheDocument());
  councilFeed({ A: 7, B: 2 });
  fireEvent.click(screen.getByRole('button', { name: 'Load new readings' }));
  await screen.findByText('2 of 2 council readings have a usable value, time and position.');
  expect(detectorCard()).not.toBeInTheDocument();
});

it.each([
  ['the toggle', () => fireEvent.click(screen.getByLabelText('Live traffic')), () => fireEvent.click(screen.getByLabelText('Live traffic'))],
  ['Back and Forward', () => go('/?view=3d'), () => go('/?view=3d&traffic=1')],
])('forgets a detector pick when traffic goes off and on by %s', async (name, off, on) => {
  await pickDetector();
  off();
  expect(detectorCard()).not.toBeInTheDocument();
  on();
  await screen.findByRole('button', { name: 'Load new readings' });
  expect(detectorCard()).not.toBeInTheDocument();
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

it('colours the ward figure like the ward on the map', async () => {
  render(<CityView />);
  const figure = await screen.findByTestId('ward-figure');
  const count = Number(figure.querySelector('strong').textContent);
  expect(figure.style.getPropertyValue('--bar')).toBe(getForecastBand(count).color);
});

it('explains when the city data cannot load', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, headers: new Headers() })));
  render(<CityView />);
  expect(await screen.findByText('The city data could not load.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open the ward map' })).toBeInTheDocument();
});

const block = { uid: 'NS56NE_1', height: 32.8, highest: 82.4, estimated: false };

function narrow() {
  vi.stubGlobal('matchMedia', (query) => ({
    matches: query === '(max-width: 960px)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

it('puts the picked block card in the side column on a wide screen and under the map on a narrow one', async () => {
  const { unmount } = render(<CityView />);
  await screen.findByRole('slider');
  const wideMap = await mapOptions();
  act(() => wideMap.onPick({ kind: 'block', properties: block, wardId: null }));
  const wide = screen.getByRole('region', { name: '32.8 m average height' });
  // Over a short map the card was squeezed until its heading and Close button were cut through.
  expect(wide.closest('.city-stage')).toBeNull();
  expect(wide.closest('aside').firstElementChild).toContainElement(wide);
  expect(document.querySelector('.city-fires-legend').closest('.city-stage')).not.toBeNull();
  expect(screen.getByRole('group', { name: 'Fly to' })).toBeInTheDocument();
  unmount();
  vi.clearAllMocks();

  narrow();
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  act(() => onPick({ kind: 'block', properties: block, wardId: null }));
  const card = screen.getByRole('region', { name: '32.8 m average height' });
  // Over a short phone map it would cover most of it and the fires legend.
  expect(card.closest('.city-stage')).toBeNull();
  const legend = card.closest('.city-notes').previousElementSibling;
  expect(legend).toHaveClass('city-fires-legend');
  expect(legend.previousElementSibling).toHaveClass('city-stage');
  expect(screen.getByRole('group', { name: 'Fly to' }).closest('.city-stage')).not.toBeNull();
});

it('puts a street map notice under the flood key on a narrow screen, so that the key is not pushed down', async () => {
  narrow();
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  render(<CityView />);
  const key = await screen.findByRole('group', { name: 'Flood map key' });
  const { onSourceError } = await mapOptions();
  act(() => onSourceError('openmaptiles'));
  const notice = screen.getByText(/Streets and names could not load/);
  expect(notice).toHaveAttribute('role', 'status');
  expect(key.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('says once, politely, what a pick or a flight did, and leaves the card silent', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const { onPick } = await mapOptions();
  const announced = () => screen.getAllByRole('status').find((item) => item.className.includes('city-visually-hidden'));
  expect(announced()).toBeEmptyDOMElement();

  // The place buttons stay disabled until the view has rendered with the map.
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'The Clyde' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'The Clyde' }));
  expect(city.fly).toHaveBeenCalled();
  expect(announced()).toHaveTextContent('Moved the map to The Clyde.');
  fireEvent.click(screen.getByRole('button', { name: 'Whole city' }));
  expect(announced()).toHaveTextContent('Showing the whole city.');

  act(() => onPick({ kind: 'block', properties: block, wardId: 'S13002975' }));
  expect(announced()).toHaveTextContent('Selected a block, 32.8 m average height.');
  expect(screen.getByRole('region', { name: '32.8 m average height' })).not.toHaveAttribute('aria-live');

  act(() => onPick({ kind: 'ward', properties: {}, wardId: 'S13002967' }));
  expect(announced()).toHaveTextContent('Selected ward Linn.');
  fireEvent.click(await screen.findByRole('button', { name: 'Show on map: NS56NE_1' }));
  expect(announced()).toHaveTextContent('Showing the block NS56NE_1, 32.8 m average height, on the map.');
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

it('keeps the table of wards in the side column, so that opening it never shrinks the map', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  const table = screen.getByText('All 23 wards as a table').closest('details');
  expect(table).not.toHaveAttribute('open');
  expect(table.closest('aside')).not.toBeNull();
});

it('describes how to move the map without a mouse, and ties the description to the map', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  expect(document.getElementById('city-map-help')).toHaveTextContent('Arrow keys move the map');
  expect(screen.getByText('How to use the map')).toBeInTheDocument();
  expect(screen.getByText(/^Touch: one finger moves the map/)).toBeInTheDocument();
  expect(screen.getByText(/^Mouse: drag to move, scroll to zoom/)).toBeInTheDocument();
});

it('says that one finger scrolls the page only where it does', async () => {
  narrow();
  render(<CityView />);
  await screen.findByRole('slider');
  expect(screen.getByText(/^Touch: one finger scrolls the page/)).toBeInTheDocument();
  expect(screen.getByText(/^Mouse: drag to move, hold Ctrl \(Cmd on a Mac\) and scroll to zoom/)).toBeInTheDocument();
});

it('has one page heading and the panels below it', async () => {
  render(<CityView />);
  await screen.findByRole('slider');
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  const names = screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent);
  expect(names).toEqual(expect.arrayContaining([
    'Dwelling fires by year', 'Traffic', 'Lists, help and sources',
  ]));
});

it('offers nothing that needs the map until there is one, and says nothing it has not done', async () => {
  let made;
  createCityMap.mockReturnValue(new Promise((done) => { made = done; }));
  render(<CityView />);
  const select = await screen.findByLabelText('Ward');
  await mapOptions();
  const clyde = screen.getByRole('button', { name: 'The Clyde' });
  const show = await screen.findByRole('button', { name: 'Show on map: NS56NE_1' });
  expect(screen.getByText('Loading the 3D map…')).toBeInTheDocument();
  expect(clyde).toBeDisabled();
  expect(show).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Flood list item' })).toBeDisabled();
  fireEvent.click(clyde);
  fireEvent.click(show);
  fireEvent.change(select, { target: { value: 'S13002975' } });
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(spoken()).toBe('');

  await act(async () => made(city));
  expect(screen.queryByText('Loading the 3D map…')).not.toBeInTheDocument();
  expect(clyde).toBeEnabled();
  // The ward chosen while waiting is shown now, and only now said.
  expect(city.fly).toHaveBeenCalledWith(expect.objectContaining({ bounds: boundsOf('S13002975') }));
  await vi.waitFor(() => expect(spoken()).toBe('Showing Calton on the map.'));
});

it('shows what Back asks for before there is a map, once there is one', async () => {
  let made;
  createCityMap.mockReturnValue(new Promise((done) => { made = done; }));
  render(<CityView />);
  fireEvent.change(await screen.findByLabelText('Ward'), { target: { value: 'S13002975' } });
  await mapOptions();
  act(() => {
    window.history.replaceState(null, '', '/?view=3d');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await act(() => new Promise((done) => setTimeout(done, 300)));
  expect(spoken()).toBe('');
  await act(async () => made(city));
  expect(city.fly.mock.calls).toEqual([[{ center: [-4.2508, 55.8606], zoom: 15, pitch: 60, bearing: -24 }]]);
  await vi.waitFor(() => expect(spoken()).toBe('Showing the opening view.'));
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
