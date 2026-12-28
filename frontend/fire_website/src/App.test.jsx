import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  BACKEND_URL: 'https://forecast.test',
  EVENTS_API_URL: '',
  EVENTS_DEMO_MODE: true,
  MAP_BASEMAP_ENABLED: true,
}));
vi.mock('./config', () => config);
vi.mock('./components/Map/RiskMap', () => ({
  default: ({ overlayMonths, overlayUntil, showConcentration, forecastPeriod, options, sourceControls, recovery, onOpenLayers, onUseBoundaries, onSelectWard }) => (
    <>
      <div aria-label="Map preview" data-overlay-months={overlayMonths} data-overlay-until={overlayUntil ?? ''}
        data-concentration={String(showConcentration)} data-forecast={forecastPeriod?.lead ?? ''} />
      <button type="button" onClick={onOpenLayers}>Layers</button>
      <button type="button" onClick={(event) => onSelectWard('0', event.currentTarget)}>Select First ward on map</button>
      <button type="button" onClick={onUseBoundaries}>Use ward boundaries only</button>
      {options}
      {sourceControls}
      {recovery}
    </>
  ),
}));

import App from './App';

const ok = (data) => ({ ok: true, json: async () => data });
// The period list stays disabled until the status and its forecast years have been rendered.
async function forecastYears() {
  const select = await screen.findByRole('combobox', { name: 'Forecast period' });
  await waitFor(() => expect(select).toBeEnabled());
  return select;
}

afterEach(() => {
  cleanup();
  config.BACKEND_URL = 'https://forecast.test';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

it.each([
  ['dark system theme', null, true, true],
  ['light system theme', null, false, false],
  ['saved dark choice', 'true', false, true],
  ['saved light choice', 'false', true, false],
  ['invalid saved choice', 'invalid', true, true],
  ['unavailable storage', null, true, true],
])('initializes the night map from %s', async (scenario, stored, systemDark, expected) => {
  if (stored !== null) localStorage.setItem('fireSightNightMode', stored);
  if (scenario === 'unavailable storage') {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage unavailable'); });
  }
  const matchMedia = vi.fn(() => ({ matches: systemDark }));
  vi.stubGlobal('matchMedia', matchMedia);
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: true }
    : { features: [] })));
  render(<App />);

  expect(screen.getByRole('checkbox', { name: 'Night mode' }).checked).toBe(expected);
  await userEvent.setup().click(screen.getByRole('button', { name: /explore the map/i }));
  expect(screen.getByRole('checkbox', { name: 'Night mode' }).checked).toBe(expected);
  if (stored !== 'true' && stored !== 'false') {
    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
  }
});

it('identifies missing production config before making requests', () => {
  config.BACKEND_URL = null;
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  expect(screen.getByRole('alert')).toHaveTextContent('Fire Sight is misconfigured');
  expect(fetch).not.toHaveBeenCalled();
});

it('loads forecasts when the configured backend is the same origin', async () => {
  config.BACKEND_URL = '';
  const fetch = vi.fn(async (url) => ok(url === '/api/status' ? { model_loaded: true } : { features: [] }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  await waitFor(() => expect(fetch).toHaveBeenCalledWith(
    '/api/strategic/wards.geojson?source=model', expect.anything(),
  ));
  expect(screen.queryByText(/misconfigured/i)).not.toBeInTheDocument();
});

it('identifies a failed status check in both views and can retry from the map', async () => {
  let statusAvailable = false;
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/api/status')) {
      if (statusAvailable) return ok({ model_loaded: false });
      throw new Error('offline');
    }
    return ok({ features: [] });
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<App />);

  const notice = /couldn’t reach the forecast service/i;
  expect(await screen.findByText(notice)).toBeInTheDocument();
  expect(screen.getByText(/sample data for demonstration/i)).toBeInTheDocument();
  expect(within(screen.getByText(notice)).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /explore the map/i }));

  const model = screen.getByRole('button', { name: 'Model' });
  expect(model).toBeDisabled();
  expect(model).toHaveAttribute('title', 'Forecast service unreachable');
  statusAvailable = true;
  await user.click(within(screen.getByText(notice)).getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(model).toHaveAttribute('title', 'Run the data pipeline first'));
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/status'))).toHaveLength(2);
});

const ring = [[-4.3, 55.8], [-4.2, 55.8], [-4.2, 55.9], [-4.3, 55.8]];
const wardGeometry = { type: 'Polygon', coordinates: [ring] };

const wardFeatures = ['First ward', 'Second ward'].map((name, index) => ({
  type: 'Feature',
  geometry: index === 0 ? wardGeometry : { type: 'MultiPolygon', coordinates: [[ring]] },
  properties: { ward_id: String(index), ward_name: name, risk_score: 66 - index },
}));

it.each([
  ['null ward properties', null],
  ['a string in place of the drivers list', { ...wardFeatures[0].properties, drivers: 'housing' }],
  ['a malformed observed count', { ...wardFeatures[0].properties, prediction: { last_observed_count: {} } }],
])('makes %s retryable and recovers when valid wards arrive', async (_label, properties) => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(ok({ model_loaded: true }))
    .mockResolvedValueOnce(ok({ features: [{ ...wardFeatures[0], properties }] }))
    .mockResolvedValueOnce(ok({ features: wardFeatures }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not read Glasgow ward data');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry ward scores' }));
  expect(await screen.findByRole('button', { name: /open first ward on the map/i })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each([
  ['missing geometry', null],
  ['an empty MultiPolygon', { type: 'MultiPolygon', coordinates: [] }],
  ['a point instead of a polygon', { type: 'Point', coordinates: ring[0] }],
  ['an open ring', { type: 'Polygon', coordinates: [[...ring.slice(0, 3), [-4.3, 55.9]]] }],
  ['a non-numeric coordinate', { type: 'Polygon', coordinates: [[ring[0], ['-4.2', 55.8], ring[2], ring[3]]] }],
])('offers map recovery for %s', async (_label, geometry) => {
  window.history.replaceState(null, '', '/?view=map');
  const fetch = vi.fn()
    .mockResolvedValueOnce(ok({ model_loaded: true }))
    .mockResolvedValueOnce(ok({ features: [{ ...wardFeatures[0], geometry }] }))
    .mockResolvedValueOnce(ok({ features: wardFeatures }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not read Glasgow ward data');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry wards' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Browse wards' })).toBeEnabled());
  await userEvent.setup().click(screen.getByRole('button', { name: 'Browse wards' }));
  expect(await screen.findByRole('option', { name: /first ward/i })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /second ward/i })).toBeInTheDocument();
});

it('keeps and clears a comparison pin through the real ward controls', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => url.endsWith('/api/status')
    ? ok({ model_loaded: true })
    : ok({ features: wardFeatures })));
  const user = userEvent.setup();
  render(<App />);

  function button(name) {
    return screen.getByRole('button', { name });
  }
  async function openWard(name) {
    await user.click(button('Browse wards'));
    await user.click(within(screen.getByRole('listbox', { name: 'Matching wards' })).getByRole('option', { name: new RegExp(name) }));
  }

  await user.click(await screen.findByRole('button', { name: /open first ward on the map/i }));
  await user.click(button('Pin ward for comparison'));
  expect(button('Pin ward for comparison')).toHaveAttribute('aria-pressed', 'true');
  await user.click(button('Pin ward for comparison'));
  expect(button('Pin ward for comparison')).toHaveAttribute('aria-pressed', 'false');
  await user.click(button('Pin ward for comparison'));

  await user.click(button('Sample'));
  expect(await screen.findByRole('button', { name: 'Pin ward for comparison' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('link', { name: 'Fire Sight overview' }));
  await user.click(button(/open second ward on the map/i));
  expect(await screen.findByText('Pinned ward · First ward')).toBeInTheDocument();
  await user.click(button('Clear pin'));
  expect(screen.queryByText('Pinned ward · First ward')).not.toBeInTheDocument();

  await openWard('First ward');
  expect(button('Pin ward for comparison')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('heading', { name: 'First ward' })).toHaveFocus();
});

const events = (url, periods) => ok(url.endsWith('/api/status')
  ? { model_loaded: true, ward_projection_periods: periods }
  : { features: [{ ...wardFeatures[0], properties: { ward_id: 'w1', ward_name: 'Linn', risk_score: 60 } }] });
const overlayMonths = () => screen.getByLabelText('Map preview').dataset.overlayMonths;
const overlayUntil = () => screen.getByLabelText('Map preview').dataset.overlayUntil;
const slider = (name = 'Forecast timeline') => screen.getByRole('slider', { name });
const selectStop = (index, timeline = slider()) => fireEvent.change(timeline, { target: { value: String(index) } });

it('ends the events window at the end of the selected financial year in Model mode', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => events(url, [
    { lead: 1, financial_years: ['2026/2027'] },
    { lead: 2, financial_years: ['2027/2028'] },
    { lead: 3, financial_years: ['2028/2029'] },
  ])));
  const user = userEvent.setup();
  render(<App />);
  await forecastYears();
  await user.click(screen.getByRole('button', { name: /explore the map/i }));
  await user.click(screen.getByRole('button', { name: 'Map options' }));
  const year = await screen.findByRole('slider', { name: 'Forecast timeline' });
  await waitFor(() => expect(year).toBeEnabled());
  expect(year).toHaveValue('1');

  expect(overlayUntil()).toBe('2027-03-31');
  selectStop(2, year);
  expect(overlayUntil()).toBe('2028-03-31');
  selectStop(3, year);
  expect(overlayUntil()).toBe('2029-03-31');
  selectStop(0, year);
  expect(overlayUntil()).toBe('');
  expect(overlayMonths()).toBe('1');
});

it('falls back to a lead * 12 month window when a year label cannot be read', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => events(url, [
    { lead: 1, financial_years: ['2026/2027', '2027/2028'] },
    { lead: 2, financial_years: ['soon'] },
  ])));
  const user = userEvent.setup();
  render(<App />);
  await forecastYears();
  await user.click(screen.getByRole('button', { name: /explore the map/i }));
  await user.click(screen.getByRole('button', { name: 'Map options' }));
  const year = await screen.findByRole('slider', { name: 'Forecast timeline' });
  await waitFor(() => expect(year).toBeEnabled());
  expect(year).toHaveValue('1');

  expect([overlayMonths(), overlayUntil()]).toEqual(['12', '']);
  selectStop(2, year);
  expect([overlayMonths(), overlayUntil()]).toEqual(['24', '']);
});

it('keeps the sample periods on their 6, 12 and 18 month windows', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: false }
    : { features: [] })));
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /explore the map/i }));
  await user.click(screen.getByRole('button', { name: 'Map options' }));
  const period = await screen.findByRole('slider', { name: 'Sample period' });

  expect(overlayMonths()).toBe('1');
  for (const [stop, months] of [[1, '6'], [2, '12'], [3, '18']]) {
    selectStop(stop, period);
    expect(overlayMonths()).toBe(months);
    expect(overlayUntil()).toBe('');
  }
});

it('explains that the period updates the overview and carries into the explorer', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => events(url, [{ lead: 1, financial_years: ['2026/2027'] }])));
  render(<App />);
  const select = await screen.findByRole('combobox', { name: 'Forecast period' });
  expect(select).toHaveAccessibleDescription(/changes the map preview and ranking and sets the year for the explorer/i);
});

const releasePeriods = [
  { lead: 1, financial_years: ['2026/2027'] },
  { lead: 2, financial_years: ['2027/2028'] },
];

function mockRelease() {
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: true, ward_projection_periods: releasePeriods }
    : { features: wardFeatures })));
}

it('lets the first Tab on a cold map skip to ward search without changing the address', async () => {
  window.history.replaceState(null, '', '/?view=map');
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  const search = screen.getByRole('combobox', { name: 'Find a ward' });
  await user.tab();
  expect(screen.getByRole('link', { name: 'Skip to ward search' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(search).toHaveFocus();
  expect(window.location.hash).toBe('');

  await waitFor(() => expect(screen.getByRole('button', { name: 'Browse wards' })).toBeEnabled());
  await user.keyboard('{ArrowDown}{Enter}');
  expect(screen.getByRole('heading', { name: 'First ward' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(search).toHaveFocus();
});

it('opens a cold ward link with its year, source, map layers and pin', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&fy=2&source=model&layers=premises,events,forecast&pin=1');
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  const ward = await screen.findByRole('heading', { name: 'First ward' });
  expect(ward).toHaveFocus();
  expect(screen.getByRole('heading', { name: 'Pinned ward · Second ward' })).toBeInTheDocument();
  expect(slider()).toHaveValue('2');
  await waitFor(() => expect(document.title).toBe('First ward · FY 2027/28 · Fire Sight'));

  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValueOnce();
  await user.click(screen.getByRole('button', { name: 'Copy link' }));
  expect(clipboard).toHaveBeenCalledWith(window.location.href);
  expect(await screen.findByText('Link copied.')).toHaveAttribute('role', 'status');

  clipboard.mockRejectedValueOnce(new Error('Permission denied'));
  await user.click(screen.getByRole('button', { name: 'Copy link' }));
  const link = await screen.findByRole('textbox', { name: 'Ward link' });
  expect(link).toHaveValue(window.location.href);
  await user.click(link);
  expect(link.selectionEnd - link.selectionStart).toBe(link.value.length);
  selectStop(1);
  expect(new URL(window.location.href).searchParams.get('fy')).toBe('1');
  expect(link).toHaveValue(window.location.href);
  selectStop(2);

  await user.click(screen.getByRole('button', { name: 'Layers' }));
  expect(screen.getByRole('checkbox', { name: /Sample premises/ })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /Sample events/ })).toBeChecked();
  expect(slider()).toHaveAttribute('aria-valuetext', 'FY 2027/28, annual estimate');
});

it('pushes map, ward and options while replacing tabs, year, layer and pin changes', async () => {
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  await forecastYears();
  await user.click(screen.getByRole('button', { name: 'Explore the map' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Browse wards' })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Browse wards' }));
  await user.click(within(screen.getByRole('listbox', { name: 'Matching wards' })).getByRole('option', { name: /First ward/ }));
  selectStop(2);
  await user.click(screen.getByRole('button', { name: 'Pin ward for comparison' }));
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
    view: 'map', ward: '0', fy: '2', layers: 'forecast', pin: '0',
  });

  const entries = window.history.length;
  await user.click(screen.getByRole('tab', { name: 'Layers' }));
  await user.click(screen.getByRole('checkbox', { name: /Sample premises/ }));
  expect(new URLSearchParams(window.location.search).get('layers')).toBe('premises,forecast');
  expect(window.history.length).toBe(entries);
  expect(window.history.state.fireSightPanel).toBe('layers');

  window.history.back();
  await waitFor(() => expect(window.location.search).toBe('?view=map&fy=1&layers=forecast'));
  expect(screen.getByRole('heading', { name: 'Glasgow ward map' })).toHaveFocus();
  window.history.back();
  expect(await screen.findByRole('heading', { name: 'Glasgow fire forecasts' })).toHaveFocus();
  window.history.forward();
  expect(await screen.findByRole('heading', { name: 'Glasgow ward map' })).toHaveFocus();
  window.history.forward();
  expect(await screen.findByRole('checkbox', { name: /Sample premises/ })).toBeChecked();
  expect(slider()).toHaveValue('2');
});

it('drops invalid values after valid model data arrives and leaves other query parameters intact', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=invalid&fy=99&source=bad&layers=unknown&pin=nope&campaign=share');
  mockRelease();
  render(<App />);

  await waitFor(() => expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
    campaign: 'share', view: 'map',
  }));
  expect(overlayMonths()).toBe('12');
  expect(screen.queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument();
});

it('retains the requested model ward, pin and year through a status and ward failure', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&fy=2&source=model&layers=forecast&pin=1');
  let statusAvailable = false;
  let modelWardsAvailable = false;
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url.endsWith('/api/status')) {
      if (!statusAvailable) throw new Error('offline');
      return ok({ model_loaded: true, ward_projection_periods: releasePeriods });
    }
    if (url.endsWith('source=mock')) return ok({ features: [] });
    return modelWardsAvailable ? ok({ features: wardFeatures }) : ok({ features: null });
  }));
  const user = userEvent.setup();
  render(<App />);

  const notice = await screen.findByText(/couldn’t reach the forecast service/i);
  expect(new URLSearchParams(window.location.search).get('source')).toBe('model');
  statusAvailable = true;
  await user.click(within(notice).getByRole('button', { name: 'Retry' }));
  const retry = await screen.findByRole('button', { name: 'Retry wards' });
  expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
    view: 'map', ward: '0', fy: '2', source: 'model', layers: 'forecast', pin: '1',
  });

  modelWardsAvailable = true;
  await user.click(retry);
  expect(await screen.findByRole('heading', { name: 'First ward' })).toHaveFocus();
  expect(screen.getByRole('heading', { name: 'Pinned ward · Second ward' })).toBeInTheDocument();
  expect(slider()).toHaveValue('2');
});

it('retains an explicit baseline on cold load', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&fy=0&source=model');
  mockRelease();
  render(<App />);

  await screen.findByRole('heading', { name: 'First ward' });
  expect(slider()).toHaveValue('0');
  expect(new URLSearchParams(window.location.search).get('fy')).toBe('0');
});

it('includes the effective source and year when copying an implicit model view', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0');
  mockRelease();
  const user = userEvent.setup();
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  render(<App />);

  await user.click(await screen.findByRole('button', { name: 'Copy link' }));
  const link = new URL(clipboard.mock.calls[0][0]);
  expect(Object.fromEntries(link.searchParams)).toEqual({ view: 'map', ward: '0', fy: '1', source: 'model' });
  expect(window.location.search).toBe('?view=map&ward=0');
});

it('retains an implicit model address through a temporary service failure and restores it on retry', async () => {
  const search = '?view=map&ward=0&fy=2&layers=forecast&pin=1';
  window.history.replaceState(null, '', '/' + search);
  let modelAvailable = false;
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url.endsWith('/api/status')) {
      if (!modelAvailable) throw new Error('offline');
      return ok({ model_loaded: true, ward_projection_periods: releasePeriods });
    }
    return ok({ features: url.endsWith('source=model') ? wardFeatures : [] });
  }));
  const user = userEvent.setup();
  render(<App />);

  const notice = await screen.findByText(/couldn’t reach the forecast service/i);
  await screen.findByText('No wards are available.');
  expect(window.location.search).toBe(search);
  modelAvailable = true;
  await user.click(within(notice).getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('heading', { name: 'First ward' })).toHaveFocus();
  expect(screen.getByRole('heading', { name: 'Pinned ward · Second ward' })).toBeVisible();
  expect(slider()).toHaveValue('2');
  expect(window.location.search).toBe(search);
});

it.each([
  ['model baseline', 'source=model&fy=0', 'Forecast timeline', true],
  ['explicit sample', 'source=mock', 'Sample period', false],
])('clears requested forecast colouring for a cold %s link', async (_label, query, periodName, annual) => {
  window.history.replaceState(null, '', '/?view=map&' + query + '&layers=forecast');
  mockRelease();
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => expect(new URLSearchParams(window.location.search).has('layers')).toBe(false));

  await user.click(screen.getByRole('button', { name: 'Layers' }));
  const timeline = await screen.findByRole('slider', { name: periodName });
  // The forecast stops arrive with the status, which can follow the wards.
  await waitFor(() => expect(Number(timeline.max)).toBeGreaterThanOrEqual(2));
  selectStop(2, timeline);
  expect(new URLSearchParams(window.location.search).get('layers')).toBe(annual ? 'forecast' : null);
  expect(screen.getByLabelText('Map preview')).toHaveAttribute('data-forecast', annual ? '2' : '');
});

it('consumes a dismissed city sheet entry and keeps tweaks on the returned city view', async () => {
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  await forecastYears();
  await user.click(screen.getByRole('button', { name: 'Explore the map' }));
  await user.click(screen.getByRole('button', { name: 'Layers' }));
  await user.click(screen.getByRole('checkbox', { name: /Sample premises/ }));
  await user.click(screen.getByRole('button', { name: 'Close map options' }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Map options' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Layers' })).toHaveFocus();
  expect(new URLSearchParams(window.location.search).get('layers')).toBe('premises,forecast');
  window.history.back();
  expect(await screen.findByRole('heading', { name: 'Glasgow fire forecasts' })).toHaveFocus();
  window.history.forward();
  expect(await screen.findByRole('heading', { name: 'Glasgow ward map' })).toHaveFocus();
  expect(new URLSearchParams(window.location.search).get('layers')).toBe('premises,forecast');
});

it('uses an available sample ward when a healthy status response confirms there is no model', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&fy=2&source=model&layers=forecast&pin=1');
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: false }
    : { features: wardFeatures })));
  const user = userEvent.setup();
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  render(<App />);

  const button = await screen.findByRole('button', { name: 'Copy link' });
  const query = new URLSearchParams(window.location.search);
  expect(Object.fromEntries(query)).toEqual({ view: 'map', ward: '0', source: 'mock', pin: '1' });
  await user.click(button);
  expect(new URL(clipboard.mock.calls[0][0]).searchParams.get('source')).toBe('mock');
  expect(slider('Sample period')).toHaveValue('0');
});

it('restores a concentration layer URL for Model and removes it when explicitly switching to Sample', async () => {
  window.history.replaceState(null, '', '/?view=map&source=model&layers=concentration');
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  const map = screen.getByLabelText('Map preview');
  await waitFor(() => expect(map).toHaveAttribute('data-concentration', 'true'));
  await user.click(screen.getByRole('button', { name: 'Layers' }));
  expect(screen.getByRole('checkbox', { name: /High DataZone concentration/ })).toBeChecked();
  selectStop(1);
  expect(map).toHaveAttribute('data-concentration', 'false');
  expect(new URLSearchParams(window.location.search).get('layers')).toBe('forecast,concentration');
  selectStop(0);
  expect(map).toHaveAttribute('data-concentration', 'true');

  await user.click(screen.getByRole('button', { name: 'Sample' }));
  expect(map).toHaveAttribute('data-concentration', 'false');
  expect(new URLSearchParams(window.location.search).has('layers')).toBe(false);
  expect(screen.queryByRole('checkbox', { name: /High DataZone concentration/ })).not.toBeInTheDocument();
});

it('keeps the selected year and the saved theme when returning to the overview', async () => {
  mockRelease();
  const user = userEvent.setup();
  render(<App />);
  await user.selectOptions(await forecastYears(), '2');
  await user.click(screen.getByRole('button', { name: 'Explore the map' }));

  const toggle = screen.getByRole('checkbox', { name: 'Night mode' });
  await user.click(toggle);
  expect(toggle).toBeChecked();
  expect(screen.getByText(/Fire Sight forecasts use SFRS observations/)).not.toHaveClass('source-notice-warning');
  await user.click(screen.getByRole('link', { name: 'Fire Sight overview' }));
  expect(screen.getByRole('heading', { name: 'Glasgow fire forecasts' })).toHaveFocus();
  expect(screen.getByRole('main')).toHaveClass('night-mode');
  expect(screen.getByRole('combobox', { name: 'Forecast period' })).toHaveValue('2');
  expect(localStorage.getItem('fireSightNightMode')).toBe('true');

  const overviewToggle = screen.getByRole('checkbox', { name: 'Night mode' });
  expect(overviewToggle).toBeChecked();
  const beforeToggle = window.location.href;
  const entries = window.history.length;
  await user.click(overviewToggle);
  expect(overviewToggle).toHaveFocus();
  expect(overviewToggle).not.toBeChecked();
  expect(window.location.href).toBe(beforeToggle);
  expect(window.history.length).toBe(entries);
  expect(localStorage.getItem('fireSightNightMode')).toBe('false');
  await user.click(screen.getByRole('button', { name: 'Explore the map' }));
  expect(screen.getByRole('checkbox', { name: 'Night mode' })).not.toBeChecked();
});

it('emphasizes the sample notice only when sample data are shown', async () => {
  mockRelease();
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: 'Explore the map' }));
  const model = await screen.findByText(/Fire Sight forecasts use SFRS observations/);
  expect(model).not.toHaveClass('source-notice-warning');

  await user.click(screen.getByRole('button', { name: 'Sample' }));
  expect(screen.getByText('Sample data for demonstration.')).toHaveClass('source-notice-warning');
});


it('links a direct ward to the overview while preserving its previous history entry', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&fy=2&source=model&layers=patterns,concentration&pin=1&campaign=share');
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  const brand = screen.getByRole('link', { name: 'Fire Sight overview' });
  await waitFor(() => expect(slider()).toHaveAttribute('aria-valuetext', 'Baseline'));
  const explorerUrl = window.location.href;
  const overviewUrl = new URL(brand.href);
  expect(Object.fromEntries(overviewUrl.searchParams)).toEqual({
    fy: '2', source: 'model', layers: 'patterns,concentration', pin: '1', campaign: 'share',
  });
  await user.click(brand);
  expect(window.location.href).toBe(overviewUrl.href);
  expect(screen.getByRole('heading', { name: 'Glasgow fire forecasts' })).toHaveFocus();

  window.history.back();
  expect(await screen.findByRole('heading', { name: 'First ward' })).toHaveFocus();
  expect(window.location.href).toBe(explorerUrl);
  window.history.forward();
  await screen.findByRole('heading', { name: 'Glasgow fire forecasts' });
  expect(window.location.href).toBe(overviewUrl.href);
});


it('identifies a zero sample estimate and its period in the ward peek', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&source=mock&fy=6');
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: true }
    : { features: [{ ...wardFeatures[0], properties: {
        ...wardFeatures[0].properties,
        prediction: { period_unit: 'months', projections: [{ lead: 6, forecast: 0 }] },
      } }] })));
  render(<App />);

  const peek = await screen.findByText(/sample months 1–6 · 0 sample incidents/i);
  expect(peek).toHaveClass('explorer-peek-summary');
  expect(peek).not.toHaveTextContent('dwelling fires');
});


it('returns focus to a map opener after dismissing the options from another tab', async () => {
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  await user.click(screen.getByRole('button', { name: 'Explore the map' }));
  const opener = screen.getByRole('button', { name: 'Select First ward on map' });
  await user.click(opener);
  await user.click(await screen.findByRole('tab', { name: 'Layers' }));
  await user.keyboard('{Escape}');
  expect(opener).toHaveFocus();
});

it('keeps keyboard focus on a persistent control when the street map is removed', async () => {
  mockRelease();
  const user = userEvent.setup();
  render(<App />);

  await forecastYears();
  await user.click(screen.getByRole('button', { name: 'Explore the map' }));
  await user.click(screen.getByRole('button', { name: 'Use ward boundaries only' }));
  expect(screen.getByRole('button', { name: 'Map options' })).toHaveFocus();
  expect(new URLSearchParams(window.location.search).get('layers')).toBe('boundaries,forecast');
});

const govan = {
  type: 'Feature',
  geometry: wardGeometry,
  properties: {
    ward_id: 'S13002967', ward_name: 'Govan', risk_score: 70,
    prediction: {
      period_unit: 'financial_year',
      projections: [
        { lead: 1, financial_year: '2026/2027', forecast: 37 },
        { lead: 2, financial_year: '2027/2028', forecast: 39 },
      ],
    },
  },
};

function mockGovanRelease() {
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: true, ward_projection_periods: releasePeriods }
    : { features: [govan] })));
}

async function expectGovanForecast(stop, year, estimate) {
  expect(await screen.findByRole('heading', { name: 'Govan' })).toBeInTheDocument();
  await waitFor(() => expect(slider()).toHaveValue(stop));
  expect(slider()).toHaveAttribute('aria-valuetext', year + ', annual estimate');
  expect(screen.getByLabelText('Map preview')).toHaveAttribute('data-forecast', stop);
  expect(document.querySelector('.explorer-peek-summary')).toHaveTextContent(`${year} · ${estimate} dwelling fires`);
  const query = new URLSearchParams(window.location.search);
  expect([query.get('fy'), query.get('layers')]).toEqual([stop, 'forecast']);
}

it.each([
  ['the main map link', (user) => user.click(screen.getByRole('button', { name: 'Explore the map' })), false],
  ['an overview ward polygon', (user) => user.click(screen.getByRole('button', { name: /^Govan: 39 dwelling fires/ })), true],
  ['a ranking row', (user) => user.click(screen.getByRole('button', { name: /open govan on the map, 39 dwelling fires/i })), true],
])('opens FY 2027/28 from %s with matching map, timeline and ward card', async (_label, open, withWard) => {
  mockGovanRelease();
  const user = userEvent.setup();
  render(<App />);
  await user.selectOptions(await forecastYears(), '2');
  await screen.findByRole('button', { name: /open govan on the map, 39 dwelling fires/i });
  await open(user);
  if (!withWard) {
    await user.click(screen.getByRole('button', { name: 'Browse wards' }));
    await user.click(within(screen.getByRole('listbox', { name: 'Matching wards' })).getByRole('option', { name: /Govan/ }));
  }
  await expectGovanForecast('2', 'FY 2027/28', 39);
});

it('restores FY 2027/28 and Govan through Back, Forward and a cold copied link', async () => {
  mockGovanRelease();
  const user = userEvent.setup();
  render(<App />);
  await user.selectOptions(await forecastYears(), '2');
  await user.click(await screen.findByRole('button', { name: /open govan on the map, 39 dwelling fires/i }));
  await expectGovanForecast('2', 'FY 2027/28', 39);

  window.history.back();
  expect(await screen.findByRole('heading', { name: 'Glasgow fire forecasts' })).toHaveFocus();
  expect(screen.getByRole('combobox', { name: 'Forecast period' })).toHaveValue('2');
  window.history.forward();
  await expectGovanForecast('2', 'FY 2027/28', 39);

  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValueOnce();
  await user.click(screen.getByRole('button', { name: 'Copy link' }));
  const copied = clipboard.mock.calls[0][0];
  cleanup();
  window.history.replaceState(null, '', copied);
  render(<App />);
  await expectGovanForecast('2', 'FY 2027/28', 39);
  expect(new URLSearchParams(window.location.search).get('source')).toBe('model');
});

it('keeps a baseline overview selection on the baseline map and steps from it', async () => {
  mockGovanRelease();
  const user = userEvent.setup();
  render(<App />);
  await user.selectOptions(await forecastYears(), '0');
  await user.click(await screen.findByRole('button', { name: /open govan on the map, 70 out of 100/i }));

  expect(await screen.findByRole('heading', { name: 'Govan' })).toBeInTheDocument();
  expect(slider()).toHaveValue('0');
  expect(slider()).toHaveAttribute('aria-valuetext', 'Baseline');
  expect(screen.getByLabelText('Map preview')).toHaveAttribute('data-forecast', '');
  expect(new URLSearchParams(window.location.search).get('layers')).toBeNull();

  // The next stop to the right of the displayed Baseline stop is the first release year.
  selectStop(Number(slider().value) + 1);
  await expectGovanForecast('1', 'FY 2026/27', 37);
});

it.each([
  ['a sample-only status', { model_loaded: false, data_mode: 'mock' }],
  ['an older status that still reports model data in sample-only mode', { model_loaded: true, data_mode: 'mock' }],
])('opens in Sample and never requests model wards for %s', async (scenario, status) => {
  const fetch = vi.fn(async (url) => ok(url.endsWith('/api/status') ? status : { features: wardFeatures }));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole('button', { name: 'Explore the map' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sample' })).toHaveAttribute('aria-pressed', 'true'));
  expect(screen.getByText('Sample data for demonstration.')).toHaveClass('source-notice-warning');
  const model = screen.getByRole('button', { name: 'Model' });
  expect(model).toBeDisabled();
  expect(model).toHaveAttribute('title', 'This deployment serves sample data only');
  const wardRequests = fetch.mock.calls.map(([url]) => url).filter((url) => url.includes('wards.geojson'));
  expect(wardRequests.length).toBeGreaterThan(0);
  expect(wardRequests.every((url) => url.endsWith('source=mock'))).toBe(true);
});

it('moves a shared Model link to Sample in a sample-only deployment', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&fy=2&source=model&layers=forecast');
  const fetch = vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: true, data_mode: 'mock', ward_projection_periods: [{ lead: 2, financial_years: ['2027/2028'] }] }
    : { features: wardFeatures }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  await waitFor(() => expect(new URLSearchParams(window.location.search).get('source')).toBe('mock'));
  expect(new URLSearchParams(window.location.search).has('fy')).toBe(false);
  expect(fetch.mock.calls.some(([url]) => url.includes('source=model'))).toBe(false);
});

const releaseWard = (version, financialYear, forecast) => ({
  ...wardFeatures[0],
  properties: {
    ...wardFeatures[0].properties,
    prediction: {
      source: 'model',
      period_unit: 'financial_year',
      projections: [{ lead: 1, financial_year: financialYear, forecast, lower: null, upper: null }],
    },
  },
});
const releaseStatus = (version, year) => ({
  model_loaded: true, source_version: version, ward_projection_periods: [{ lead: 1, financial_years: [year] }],
});
const releaseWards = (version, year, forecast) => ({
  data_source: 'model', source_version: version, features: [releaseWard(version, year, forecast)],
});

it('never shows an earlier release count under a newer year and recovers on retry', async () => {
  let statusCalls = 0;
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/api/status')) {
      statusCalls += 1;
      return ok(releaseStatus('new', '2027/2028'));
    }
    // A response cached before the rollover still describes the earlier release.
    return ok(url.includes('version=new') && statusCalls > 1
      ? releaseWards('new', '2027/2028', 41)
      : releaseWards('old', '2026/2027', 99));
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<App />);

  expect(await screen.findByRole('alert')).toHaveTextContent('The forecast data was updated while the map was loading.');
  expect(screen.queryByText('99')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Retry ward scores' }));

  expect(await screen.findByText('41')).toBeInTheDocument();
  expect(screen.queryByText('99')).not.toBeInTheDocument();
  const wardCalls = fetch.mock.calls.filter(([url]) => url.includes('wards.geojson'));
  expect(wardCalls.at(-1)[1]).toMatchObject({ cache: 'no-cache' });
});

it('rejects map data whose forecast year differs from the published period', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? releaseStatus('v1', '2027/2028')
    : releaseWards('v1', '2026/2027', 99))));
  render(<App />);
  expect(await screen.findByRole('alert')).toHaveTextContent('The forecast data was updated while the map was loading.');
  expect(screen.queryByText('99')).not.toBeInTheDocument();
});

it('keys cached map data to the status release and reuses it while versions agree', async () => {
  const fetch = vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? releaseStatus('v1', '2026/2027')
    : releaseWards('v1', '2026/2027', 12)));
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  expect(await screen.findByText('12')).toBeInTheDocument();
  const wardCalls = fetch.mock.calls.filter(([url]) => url.includes('wards.geojson'));
  expect(wardCalls).toHaveLength(1);
  expect(wardCalls[0][0]).toBe('https://forecast.test/api/strategic/wards.geojson?source=model&version=v1');
  expect(wardCalls[0][1]).not.toHaveProperty('cache');
});

async function pressByKeyboard(button) {
  button.focus();
  await userEvent.setup().keyboard('{Enter}');
}

// The explorer's heading shows only when focused, and then behind this notice on a small screen.
it.each([
  ['overview heading', '/', 'heading', 'Glasgow fire forecasts'],
  ['explorer’s Map options', '/?view=map', 'button', 'Map options'],
])('keeps focus on the %s when the forecast status retry fails again', async (_view, address, role, name) => {
  window.history.replaceState(null, '', address);
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/api/status')) throw new Error('offline');
    return ok({ features: [] });
  });
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  const notice = /couldn’t reach the forecast service/i;

  await pressByKeyboard(within(await screen.findByText(notice)).getByRole('button', { name: 'Retry' }));

  expect(within(await screen.findByText(notice)).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/status'))).toHaveLength(2);
  expect(screen.getByRole(role, { name })).toHaveFocus();
});

it('keeps focus on the ranking heading when the ward score retry fails again', async () => {
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/api/status')) return ok({ model_loaded: true });
    throw new Error('offline');
  });
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  await pressByKeyboard(await screen.findByRole('button', { name: 'Retry ward scores' }));

  expect(await screen.findByRole('button', { name: 'Retry ward scores' })).toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url]) => url.includes('wards.geojson'))).toHaveLength(2);
  expect(screen.getByRole('heading', { name: 'Top five wards' })).toHaveFocus();
});

it('still closes the ward panel with Escape after retrying its DataZones', async () => {
  window.history.replaceState(null, '', '/?view=map&ward=0&panel=ward');
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url.endsWith('/api/status')) return ok({ model_loaded: true });
    if (url.endsWith('/zones')) throw new Error('offline');
    return ok({ features: [{ ...wardFeatures[0],
      properties: { ...wardFeatures[0].properties, score_method: 'datazone_aggregate', zone_count: 3 } }] });
  }));
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: 'Show evidence' }));
  await user.click(screen.getByRole('button', { name: 'Show DataZones (3)' }));

  await pressByKeyboard(await screen.findByRole('button', { name: 'Retry DataZones' }));
  expect(await screen.findByRole('button', { name: 'Retry DataZones' })).toBeInTheDocument();
  await user.keyboard('{Escape}');

  expect(screen.queryByRole('button', { name: 'Close map options' })).not.toBeInTheDocument();
});
