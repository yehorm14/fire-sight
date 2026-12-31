import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WarningCard from './WarningCard';
import { WarningsList, WarningsToggle } from './WarningsPanel';
import { REFRESH_MS, useWarnings } from './useWarnings';
import { warningShapes, warningsOf } from './warnings';
import { warningsLayer } from './warningsLayer';

const flood = (code, severityLevel, more = {}) => ({
  floodAreaID: code, severityLevel, description: `Area ${code}`, floodArea: { riverOrSea: 'Derwent', county: 'Cumberland' },
  message: 'Levels are high.\n\nTake care.\n', timeMessageChanged: '2026-12-29T08:52:00', ...more,
});
const AREAS = { areas: { '011WAFDW': [-3.1371, 54.5616], '054WATBT1': [1.7, 52.6] } };
const items = [flood('011WAFDW', 3), flood('054WATBT1', 2), flood('063WAT23West', 4), flood('999NEW', 1)];

it('keeps what is in force, the most severe first, and says so of one that has no place yet', () => {
  expect(warningsOf({ items }, AREAS).map(({ code, level, at }) => [code, level, at])).toEqual([
    ['999NEW', 1, null], ['054WATBT1', 2, [1.7, 52.6]], ['011WAFDW', 3, [-3.1371, 54.5616]],
  ]);
  expect(warningShapes(warningsOf({ items }, AREAS)).features.map(({ properties }) => properties.name)).toEqual(['Area 054WATBT1', 'Area 011WAFDW']);
});

it('drops an entry that is not as documented, and refuses an answer that is no list', () => {
  expect(warningsOf({ items: [flood('../x', 2), flood('011WAFDW', 9), null, {}] }, AREAS)).toEqual([]);
  expect(warningsOf({ items: 'none' }, AREAS)).toBeNull();
  expect(warningsOf({}, AREAS)).toBeNull();
});

it('gives no place to a code that the file of areas does not hold, whatever it is called', () => {
  const list = warningsOf({ items: [flood('constructor', 1), flood('__proto__', 2)] }, AREAS);
  expect(list.map(({ code, at }) => [code, at])).toEqual([['constructor', null], ['__proto__', null]]);
  expect(warningShapes(list).features).toEqual([]);
});

it('draws the area of the picked warning, and nothing while off', () => {
  expect(warningsLayer.sources({ warnings: null })).toEqual({});
  expect(warningsLayer.layers({ warnings: null })).toEqual({});
  const state = { warnings: { url: 'blob:list', area: 'blob:area' } };
  expect(warningsLayer.sources(state)['warning-area'].data).toBe('blob:area');
  expect(Object.keys(warningsLayer.sources({ warnings: { url: 'blob:list', area: null } }))).toEqual(['warnings']);
});

let answers;
let outline;
beforeEach(() => {
  outline = () => new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }));
  answers = { items };
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url.startsWith('/')) return new Response(JSON.stringify(AREAS));
    if (url.endsWith('/polygon')) return outline();
    return answers ? new Response(JSON.stringify(answers)) : new Response('', { status: 503 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const hook = (entry, picked = null) => renderHook(() => useWarnings({ entry, update: () => {}, picked }));

it('asks for nothing while off, and asks again every quarter of an hour while on, keeping the last list if that fails', async () => {
  hook({ warnings: null });
  expect(fetch).not.toHaveBeenCalled();
  vi.useFakeTimers();
  const { result } = hook({ warnings: '1' });
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(result.current.list).toHaveLength(3);
  expect(result.current.stale).toBe(false);
  answers = { items: items.slice(0, 1) };
  await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
  expect(result.current.list).toHaveLength(1);
  answers = null;
  await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
  expect(result.current.list).toHaveLength(1);
  expect(result.current.stale).toBe(true);
});

/** The map's worker keeps the content policy of the release it was first loaded with, so it must never ask another site. */
it('asks for the area on the page, and gives the map no address of another site', async () => {
  const { result } = hook({ warnings: '1' }, '011WAFDW');
  await waitFor(() => expect(result.current.mapState?.area).toBeTruthy());
  expect(fetch.mock.calls.map(([url]) => url)).toContain('https://environment.data.gov.uk/flood-monitoring/id/floodAreas/011WAFDW/polygon');
  const sources = Object.values(warningsLayer.sources({ warnings: result.current.mapState }));
  expect(sources).toHaveLength(2);
  for (const { data } of sources) expect(data).toMatch(/^uk-risk:/);
  expect(result.current.areaFailed).toBe(false);
});

it.each([['no answer', () => new Response('', { status: 503 })], ['no shapes', () => new Response('{}')]])(
  'says on the card that the area is missing (%s)', async (_, wrong) => {
    outline = wrong;
    const { result } = hook({ warnings: '1' }, '011WAFDW');
    await waitFor(() => expect(result.current.areaFailed).toBe(true));
    render(<WarningCard warning={warningsOf({ items }, AREAS)[2]} areaFailed onClose={() => {}} />);
    expect(screen.getByRole('region')).toHaveTextContent('The outline of where it applies could not load.');
    expect(screen.getByRole('region')).not.toHaveTextContent('blue area');
  },
);

const ready = (list, more) => ({ on: true, status: 'ready', list, checked: new Date(2026, 11, 29, 12, 10), stale: false, retry: () => {}, ...more });

it('lists every warning in force in words, and shows one on the map', () => {
  const onShow = vi.fn();
  const list = warningsOf({ items }, AREAS);
  render(<WarningsList warnings={ready(list)} onShow={onShow} />);
  expect(screen.getByText('Flood warnings in England (3)')).toBeInTheDocument();
  expect(screen.getByText(/Checked at 12:10/)).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Severe flood warnings' })).getByText('Area 999NEW')).toBeInTheDocument();
  for (const some of screen.getAllByRole('list')) expect(some).toHaveClass('city-nearest');
  fireEvent.click(screen.getByRole('button', { name: 'Area 054WATBT1' }));
  expect(onShow).toHaveBeenCalledWith(list[1]);
  expect(screen.queryByRole('button', { name: 'Area 999NEW' })).not.toBeInTheDocument();
});

it('says that there are none, and that a list is old, rather than leaving it to be guessed', () => {
  const { rerender } = render(<WarningsList warnings={ready([])} onShow={null} />);
  expect(screen.getByText(/No flood warnings or alerts are in force in England/)).toBeInTheDocument();
  rerender(<WarningsList warnings={ready([], { stale: true })} onShow={null} />);
  expect(screen.getByText(/could not be refreshed/)).toBeInTheDocument();
});

it('gives the message of a warning as the agency wrote it, with where to get help', () => {
  render(<WarningCard warning={warningsOf({ items }, AREAS)[1]} onClose={() => {}} />);
  const card = screen.getByRole('region', { name: 'Area 054WATBT1' });
  expect(card).toHaveTextContent('Flood warning: flooding is expected, act now');
  expect(card).toHaveTextContent('Levels are high.');
  expect(card).toHaveTextContent('29 December, 08:52');
  expect(within(card).getByRole('link', { name: /Check for flooding/ })).toHaveAttribute('href', 'https://check-for-flooding.service.gov.uk/');
  expect(card).toHaveTextContent('In an emergency call 999');
});

it('keeps the message closed on a phone, where it would cover the area', () => {
  const [, warning] = warningsOf({ items }, AREAS);
  const { rerender } = render(<WarningCard warning={warning} compact onClose={() => {}} />);
  const message = () => screen.getByText('The agency’s message').closest('details');
  expect(message().open).toBe(false);
  rerender(<WarningCard warning={warning} onClose={() => {}} />);
  expect(message().open).toBe(true);
});

it('is switched on by a switch that says where it works', () => {
  const setOn = vi.fn();
  render(<WarningsToggle warnings={{ on: false, setOn }} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Live flood warnings (England)' }));
  expect(setOn).toHaveBeenCalledWith(true);
});
