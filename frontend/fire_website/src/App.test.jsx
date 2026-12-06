import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({
  BACKEND_URL: 'https://forecast.test',
  EVENTS_API_URL: '',
  EVENTS_DEMO_MODE: false,
}));
vi.mock('./config', () => config);
vi.mock('./components/Map/RiskMap', () => ({
  default: ({ overlayMonths, overlayUntil }) => (
    <div aria-label="Map preview" data-overlay-months={overlayMonths} data-overlay-until={overlayUntil ?? ''} />
  ),
}));

import App from './App';

const ok = (data) => ({ ok: true, json: async () => data });

afterEach(() => {
  cleanup();
  config.BACKEND_URL = 'https://forecast.test';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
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

const wardFeatures = ['First ward', 'Second ward'].map((name, index) => ({
  properties: { ward_id: String(index), ward_name: name, risk_score: 66 - index },
}));

it.each([
  ['null ward properties', null],
  ['a string in place of the drivers list', { ...wardFeatures[0].properties, drivers: 'housing' }],
  ['a malformed observed count', { ...wardFeatures[0].properties, prediction: { last_observed_count: {} } }],
])('makes %s retryable and recovers when valid wards arrive', async (_label, properties) => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(ok({ model_loaded: true }))
    .mockResolvedValueOnce(ok({ features: [{ properties }] }))
    .mockResolvedValueOnce(ok({ features: wardFeatures }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not read Glasgow ward data');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry ward scores' }));
  expect(await screen.findByRole('button', { name: /open first ward on the map/i })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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
    await user.click(within(screen.getByRole('list', { name: 'Matching wards' })).getByRole('button', { name }));
  }

  await user.click(await screen.findByRole('button', { name: /open first ward on the map/i }));
  await user.click(button('Pin ward for comparison'));
  expect(button('Pin ward for comparison')).toHaveAttribute('aria-pressed', 'true');
  await user.click(button('Pin ward for comparison'));
  expect(button('Pin ward for comparison')).toHaveAttribute('aria-pressed', 'false');
  await user.click(button('Pin ward for comparison'));

  await user.click(button('Sample'));
  expect(await screen.findByRole('button', { name: 'Pin ward for comparison' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(button(/overview/i));
  await user.click(button(/open second ward on the map/i));
  expect(await screen.findByText('Pinned ward · First ward')).toBeInTheDocument();
  await user.click(button('Clear pin'));
  expect(screen.queryByText('Pinned ward · First ward')).not.toBeInTheDocument();

  await openWard('First ward');
  expect(button('Pin ward for comparison')).toHaveAttribute('aria-pressed', 'false');
});

const events = (url, periods) => ok(url.endsWith('/api/status')
  ? { model_loaded: true, ward_projection_periods: periods }
  : { features: [{ properties: { ward_id: 'w1', ward_name: 'Linn', risk_score: 60 } }] });
const overlayMonths = () => screen.getByLabelText('Map preview').dataset.overlayMonths;
const overlayUntil = () => screen.getByLabelText('Map preview').dataset.overlayUntil;

it('ends the events window at the end of the selected financial year in Model mode', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => events(url, [
    { lead: 1, financial_years: ['2026/2027'] },
    { lead: 2, financial_years: ['2027/2028'] },
    { lead: 3, financial_years: ['2028/2029'] },
  ])));
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /explore the map/i }));
  const year = await screen.findByRole('combobox', { name: 'Forecast year' });
  await waitFor(() => expect(year).toHaveValue('1'));

  expect(overlayUntil()).toBe('2027-03-31');
  await user.selectOptions(year, '2');
  expect(overlayUntil()).toBe('2028-03-31');
  await user.selectOptions(year, '3');
  expect(overlayUntil()).toBe('2029-03-31');
  await user.selectOptions(year, '0');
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
  await user.click(await screen.findByRole('button', { name: /explore the map/i }));
  const year = await screen.findByRole('combobox', { name: 'Forecast year' });
  await waitFor(() => expect(year).toHaveValue('1'));

  expect([overlayMonths(), overlayUntil()]).toEqual(['12', '']);
  await user.selectOptions(year, '2');
  expect([overlayMonths(), overlayUntil()]).toEqual(['24', '']);
});

it('keeps the sample periods on their 6, 12 and 18 month windows', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ok(url.endsWith('/api/status')
    ? { model_loaded: false }
    : { features: [] })));
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole('button', { name: /explore the map/i }));
  const period = await screen.findByRole('combobox', { name: 'Sample period' });

  expect(overlayMonths()).toBe('1');
  for (const [lead, months] of [['6', '6'], ['12', '12'], ['18', '18']]) {
    await user.selectOptions(period, lead);
    expect(overlayMonths()).toBe(months);
    expect(overlayUntil()).toBe('');
  }
});

it('explains that the overview period chooses the year the explorer opens with', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => events(url, [{ lead: 1, financial_years: ['2026/2027'] }])));
  render(<App />);
  const select = await screen.findByRole('combobox', { name: 'Forecast period' });
  expect(select).toHaveAccessibleDescription(/forecast year the map explorer opens with/i);
});
