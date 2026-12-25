import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import WardForecastDetails from '../Map/WardForecastDetails';
import WardEvidence, { WardExplanation, WardZones } from './WardEvidence';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('allows a local explanation fallback after the provider times out', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => new Promise((resolve) => {
    setTimeout(() => resolve({
      ok: true,
      json: async () => ({ source: 'local', text: 'Local ward explanation' }),
    }), 16_000);
  }));
  vi.stubGlobal('fetch', fetch);
  render(<WardEvidence ward={{ ward_id: '1', ward_name: 'First ward' }} dataSource="model" lead={0} />);

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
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

it.each(['explorer-evidence', 'top-areas'])('lists absolute DataZone bands inside %s', async (className) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ zones: [
      { datazone_id: '1', name: 'First', risk_score: 75 },
      { datazone_id: '2', name: 'Second', risk_score: 74 },
      { datazone_id: '3', name: 'Third', risk_score: 0 },
      { datazone_id: '4', name: 'Fourth', risk_score: null },
    ] }),
  })));
  render(<div className={className}><WardZones wardId="W1" /></div>);

  const list = await screen.findByRole('list', { name: 'DataZones in this ward' });
  expect(list).toHaveClass('zone-list');
  expect(screen.getByText('4 DataZones · 1 High · 1 Medium · 1 Low · 1 unavailable')).toBeInTheDocument();
  const rows = within(list).getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('75/100High Risk');
  expect(rows[1]).toHaveTextContent('74/100Medium Risk');
  expect(rows[2]).toHaveTextContent('0/100Low Risk');
  expect(rows[3]).toHaveTextContent('Score unavailable');
});

it.each([
  ['dashboard', WardEvidence],
  ['map', WardForecastDetails],
])('requires a new click when switching sources at lead 0 in the %s', async (_view, Details) => {
  const fetch = vi.fn(async (url) => {
    const source = new URL(url).searchParams.get('source');
    return { ok: true, json: async () => ({ source: 'local', text: source + ' explanation' }) };
  });
  vi.stubGlobal('fetch', fetch);
  const ward = { ward_id: 'W1', ward_name: 'Linn' };
  const view = (source) => <Details ward={ward} dataSource={source} lead={0} periods={[]} />;
  const { rerender } = render(view('model'));
  if (Details === WardForecastDetails) fireEvent.click(screen.getByRole('button', { name: 'Show evidence' }));

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
  expect(await screen.findByText('model explanation')).toBeInTheDocument();
  rerender(view('mock'));
  expect(screen.queryByText('model explanation')).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
  expect(await screen.findByText('mock explanation')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  rerender(view('model'));
  expect(screen.queryByText('mock explanation')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Explain this ward' })).toBeEnabled();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('announces request failure, retries, and labels semantic explanation text using actual provenance', async () => {
  const fetch = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, json: async () => ({
      source: 'fallback', text: 'Summary\n• Prevention\n• Capacity planning\nMore context',
    }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({
      source: 'live', text: 'Advice • First action • Second action',
    }) });
  vi.stubGlobal('fetch', fetch);
  render(<WardExplanation wardId="W1" dataSource="model" lead={1} />);

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the explanation.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry explanation' }));
  expect(await screen.findByText('Built-in template')).toBeInTheDocument();
  expect(screen.getByText('Summary')).toBeInTheDocument();
  expect(screen.getByText('More context')).toBeInTheDocument();
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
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
])('does not show an explanation from %s than the displayed ward', async (_label, change) => {
  const ward = {
    ward_id: 'W1',
    source_version: 'old',
    prediction: { period_unit: 'financial_year', projections: [{ lead: 1, financial_year: '2026/2027', forecast: 9 }] },
  };
  const body = {
    id: 'W1', data_source: 'model', source_version: 'old', source: 'fallback', text: 'Matching explanation',
    projection: { lead: 1, financial_year: '2026/2027' },
  };
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...body, ...change, text: 'Mismatched explanation' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => body }));
  render(<WardExplanation wardId="W1" ward={ward} dataSource="model" lead={1} />);

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('different data release than the map');
  expect(screen.queryByText('Mismatched explanation')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry explanation' }));
  expect(await screen.findByText('Matching explanation')).toBeInTheDocument();
});

it.each([
  ['overview', WardEvidence],
  ['map', WardForecastDetails],
])('binds the %s ward panel explanation to the ward release', async (_view, Details) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({
    id: 'W1', data_source: 'model', source_version: 'new', source: 'fallback', text: 'Newer release text',
  }) })));
  const ward = { ward_id: 'W1', ward_name: 'Linn', source_version: 'old' };
  render(<Details ward={ward} dataSource="model" lead={0} periods={[]} />);
  if (Details === WardForecastDetails) fireEvent.click(screen.getByRole('button', { name: 'Show evidence' }));

  fireEvent.click(screen.getByRole('button', { name: 'Explain this ward' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('different data release than the map');
  expect(screen.queryByText('Newer release text')).not.toBeInTheDocument();
});

it.each([
  ['failed', { ok: false, status: 500 }],
  ['unreadable', { ok: true, json: async () => ({}) }],
])('keeps focus by the DataZones when the retry after a %s answer fails too', async (_label, response) => {
  const fetch = vi.fn(async () => response);
  vi.stubGlobal('fetch', fetch);
  const ward = { ward_id: 'W1', ward_name: 'Linn', score_method: 'datazone_aggregate', zone_count: 3 };
  render(<WardForecastDetails ward={ward} dataSource="model" lead={0} periods={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show evidence' }));
  fireEvent.click(screen.getByRole('button', { name: 'Show DataZones (3)' }));
  const user = userEvent.setup();

  (await screen.findByRole('button', { name: 'Retry DataZones' })).focus();
  await user.keyboard('{Enter}');

  expect(await screen.findByRole('button', { name: 'Retry DataZones' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('heading', { name: 'Largest score contributions' })).toHaveFocus();
});
