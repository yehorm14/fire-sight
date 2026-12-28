import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import WardEvidence, { WardExplanation, WardZones } from './WardEvidence';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ok = (body) => ({ ok: true, json: async () => body });
const explain = () => fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
const forecastYear = { year: '2026/2027', forecast: true };
const calton = {
  ward_id: 'W1', ward_name: 'Calton', risk_score: 57, zone_count: 3, high_zone_count: 1,
  score_contributions: [{ component: 'Area deprivation', points: 16.24 }],
  prediction: { projections: [{ lead: 1, financial_year: '2026/2027', forecast: 9 }] },
};
const wards = (...list) => ({ source_version: 'v1', features: list.map((properties) => ({ properties })) });

function open(view) {
  const result = render(view);
  const details = result.container.querySelector('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
  return result;
}

it('asks for the scores only once it is opened, and once for every ward', async () => {
  const fetch = vi.fn(async () => ok(wards(calton, { ...calton, ward_id: 'W2', ward_name: 'Linn', risk_score: 37 })));
  vi.stubGlobal('fetch', fetch);
  const view = (id) => <WardEvidence ward={{ ward_id: id, ward_name: id }} year={forecastYear} />;
  const { rerender, container } = render(view('W1'));
  expect(fetch).not.toHaveBeenCalled();
  container.querySelector('details').open = true;
  fireEvent(container.querySelector('details'), new Event('toggle'));
  expect(await screen.findByText('57')).toBeInTheDocument();
  expect(screen.getByText('1 of 3 DataZones rated High. High means 75 or more.')).toBeInTheDocument();
  expect(screen.getByText('Area deprivation 16.2 points')).toBeInTheDocument();
  rerender(view('W2'));
  expect(screen.getByText('37')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([[forecastYear, '1'], [{ year: '2025/2026', forecast: false }, '0']])('asks for the explanation of the chosen year %o', async (year, lead) => {
  const fetch = vi.fn(async (url) => ok(url.includes('/explain') ? { text: 'Why.' } : wards(calton)));
  vi.stubGlobal('fetch', fetch);
  open(<WardEvidence ward={calton} year={year} />);
  await screen.findByText('57');
  explain();
  expect(await screen.findByText('Why.')).toBeInTheDocument();
  const query = new URL(fetch.mock.lastCall[0]).searchParams;
  expect(Object.fromEntries(query)).toEqual({ mode: 'ward', id: 'W1', source: 'model', lead });
});

it.each([
  ['no such ward', wards()],
  ['no list', {}],
  ['parts of the wrong kind', wards({ ...calton, prediction: { projections: 'none' } })],
])('says so when the service answers with %s, and keeps focus on a retry', async (_, body) => {
  const fetch = vi.fn(async () => ok(body));
  vi.stubGlobal('fetch', fetch);
  open(<WardEvidence ward={calton} year={forecastYear} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not read the ward scores.');
  screen.getByRole('button', { name: 'Retry' }).focus();
  await userEvent.setup().keyboard('{Enter}');
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('heading', { name: 'Calton' })).toHaveFocus();
});

it('allows a local explanation fallback after the provider times out', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => new Promise((resolve) => {
    setTimeout(() => resolve(ok({ source: 'local', text: 'Local ward explanation' })), 16_000);
  }));
  vi.stubGlobal('fetch', fetch);
  render(<WardExplanation wardId="W1" />);

  explain();
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  const button = screen.getByRole('button', { name: 'Loading explanation…' });
  // Not disabled, which would drop keyboard focus, and a second press asks for nothing.
  expect(button).not.toHaveAttribute('disabled');
  expect(button).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button);
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1_000));

  expect(screen.getByText('Local ward explanation')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Explain this ward' })).not.toHaveAttribute('aria-disabled');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('lists the DataZones with their absolute bands', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ok({ zones: [
    { datazone_id: '1', name: 'First', risk_score: 75 },
    { datazone_id: '2', name: 'Second', risk_score: 74 },
    { datazone_id: '3', risk_score: 0 },
    { datazone_id: '4', name: 'Fourth', risk_score: null },
  ] })));
  render(<WardZones wardId="W1" />);
  const list = await screen.findByRole('list', { name: 'DataZones in this ward' });
  expect(screen.getByText('4 DataZones: 1 high, 1 medium, 1 low, 1 unavailable')).toBeInTheDocument();
  expect(within(list).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'First 75 of 100, high risk', 'Second 74 of 100, medium risk', '3 0 of 100, low risk', 'Fourth score unavailable',
  ]);
});

it('announces request failure, retries, and labels semantic explanation text using actual provenance', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(ok({ source: 'fallback', text: 'Summary\n• Prevention\n• Capacity planning\nMore context' }))
    .mockResolvedValueOnce(ok({ source: 'live', text: 'Advice • First action • Second action' })));
  render(<WardExplanation wardId="W1" />);

  explain();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the explanation.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry explanation' }));
  expect(await screen.findByText('Built-in template')).toBeInTheDocument();
  expect(screen.getByText('Summary')).toBeInTheDocument();
  expect(screen.getByText('More context')).toBeInTheDocument();
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);

  explain();
  expect(await screen.findByText('AI-generated')).toBeInTheDocument();
  expect(screen.getByText('Advice')).toBeInTheDocument();
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each([
  ['a newer source version', { source_version: 'new' }],
  ['another financial year', { projection: { lead: 1, financial_year: '2027/2028' } }],
  ['another source', { data_source: 'mock' }],
  ['another ward', { id: 'W2' }],
])('does not show an explanation from %s than the displayed ward', async (_, change) => {
  const body = {
    id: 'W1', data_source: 'model', source_version: 'old', source: 'fallback', text: 'Matching explanation',
    projection: { lead: 1, financial_year: '2026/2027' },
  };
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(ok({ ...body, ...change, text: 'Mismatched explanation' }))
    .mockResolvedValueOnce(ok(body)));
  render(<WardExplanation wardId="W1" sourceVersion="old" step={{ lead: 1, financial_year: '2026/2027' }} />);

  explain();
  expect(await screen.findByRole('alert')).toHaveTextContent('different data release than the map');
  expect(screen.queryByText('Mismatched explanation')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry explanation' }));
  expect(await screen.findByText('Matching explanation')).toBeInTheDocument();
});
