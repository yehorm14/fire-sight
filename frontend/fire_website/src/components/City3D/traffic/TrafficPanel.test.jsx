import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import DetectorCard from './DetectorCard';
import TrafficPanel from './TrafficPanel';
import { RETRY_PAUSE_MS, useTraffic } from './useTraffic';
import { useCityLocation } from '../useCityLocation';

function Harness() {
  const traffic = useTraffic(useCityLocation());
  return <TrafficPanel traffic={traffic} />;
}

const site = (siteId) => ({ siteId, from: { description: `${siteId} Road`, long: '-4.25', lat: '55.86' } });
const reading = (groupKey, value, time = '2026-12-22T19:05:11') => ({ groupKey, time, measurements: { flow: [{ value }] } });
const feed = () => vi.fn(async (url) => ({
  ok: true,
  text: async () => JSON.stringify(url.endsWith('sites') ? [site('A'), site('B')] : [reading('A', 0), reading('B', 12), reading('GONE', 3)]),
}));

// A failed feed is asked once more after a pause, so what follows a failure arrives that much later.
const AFTER_RETRY = { timeout: RETRY_PAUSE_MS + 2_000 };
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const down = () => vi.fn(async () => ({ ok: false }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('asks the council nothing until the toggle is turned on, then describes the readings and lists them', async () => {
  const fetch = feed();
  vi.stubGlobal('fetch', fetch);
  render(<Harness />);
  expect(fetch).not.toHaveBeenCalled();

  fireEvent.click(screen.getByLabelText('Live council readings'));
  expect(await screen.findByText('2 of 3 council readings have a usable value, time and position.')).toBeInTheDocument();
  expect(screen.getByText(/Taken at 2026-12-22 19:05 UTC\. They are .+ old/)).toBeInTheDocument();
  expect(screen.getByText(/1 could not be placed/)).toHaveTextContent('1 of those placed read zero. Zero readings are common');
  // Panels work without WebGL, so nothing may claim that the map is drawing the readings.
  expect(screen.queryByText(/are on the map/)).not.toBeInTheDocument();
  expect(screen.getByText(/On the map, bigger circles mean a higher number/)).toBeInTheDocument();
  expect(screen.getByText(/The feed gives no time zone, so its times are read as UTC/)).toBeInTheDocument();
  expect(screen.getByText(/The feed states no unit/)).toBeInTheDocument();

  const summary = screen.getByText('Readings as a list (2)');
  const details = summary.closest('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(screen.getAllByRole('row').map((row) => row.textContent)).toEqual([
    'DetectorFlowTime (read as UTC)', 'A Road A019:05', 'B Road B1219:05',
  ]);
});

it('says reading has when the feed holds a single reading', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    text: async () => JSON.stringify(url.endsWith('sites') ? [site('A')] : [reading('A', 1)]),
  })));
  window.history.replaceState(null, '', '/?traffic=live');
  render(<Harness />);
  expect(await screen.findByText('1 of 1 council reading has a usable value, time and position.')).toBeInTheDocument();
});

it('says the age is unknown when a reading is dated ahead of the clock', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    text: async () => JSON.stringify(url.endsWith('sites') ? [site('A')] : [reading('A', 1, '2099-12-23T13:40:11')]),
  })));
  window.history.replaceState(null, '', '/?traffic=live');
  render(<Harness />);
  expect(await screen.findByText(/Taken at 2099-12-23 13:40 UTC/))
    .toHaveTextContent('Their age is unknown: the times are ahead of the clock on this device.');
  expect(screen.queryByText(/under a minute/)).not.toBeInTheDocument();
});

it('keeps the known age when only the newest reading is dated ahead of the clock', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    text: async () => JSON.stringify(url.endsWith('sites') ? [site('A'), site('B')] : [reading('A', 1), reading('B', 2, '2099-12-23T13:40:11')]),
  })));
  window.history.replaceState(null, '', '/?traffic=live');
  render(<Harness />);
  expect(await screen.findByText(/Taken from 2026-12-22 19:05 to 2099-12-23 13:40 UTC/))
    .toHaveTextContent(/The oldest is .+ old\. The newest is dated ahead of the clock on this device/);
});

it('offers Retry when the feed fails and recovers', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  render(<Harness />);
  fireEvent.click(screen.getByLabelText('Live council readings'));
  const retry = await screen.findByRole('button', { name: 'Retry' }, AFTER_RETRY);
  vi.stubGlobal('fetch', feed());
  fireEvent.click(retry);
  expect(await screen.findByText('2 of 3 council readings have a usable value, time and position.')).toBeInTheDocument();
});

it('shows a detector time as read as UTC', () => {
  render(<DetectorCard detector={{ id: 'A', name: 'A Road', flow: 1, time: '2026-12-22T19:05:11' }} onClose={() => {}} />);
  expect(screen.getByText(/A Road, 2026-12-22 19:05 \(read as UTC: the feed gives no time zone\)/)).toBeInTheDocument();
});

it('keeps the readings and keyboard focus on the button while new readings load', async () => {
  vi.stubGlobal('fetch', feed());
  window.history.replaceState(null, '', '/?traffic=live');
  render(<Harness />);
  await screen.findByText('2 of 3 council readings have a usable value, time and position.');
  const button = screen.getByRole('button', { name: 'Load new readings' });
  button.focus();

  let answer;
  const slow = vi.fn((url) => (url.endsWith('sites')
    ? Promise.resolve({ ok: true, text: async () => JSON.stringify([site('A')]) })
    : new Promise((resolve) => { answer = resolve; })));
  vi.stubGlobal('fetch', slow);
  fireEvent.click(button);
  const loading = screen.getByRole('button', { name: 'Loading new readings…' });
  expect(loading).toBe(button);
  expect(loading).toHaveFocus();
  expect(loading).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('2 of 3 council readings have a usable value, time and position.')).toBeInTheDocument();

  // A second press while loading asks for nothing more.
  fireEvent.click(loading);
  expect(slow).toHaveBeenCalledTimes(2);

  answer({ ok: true, text: async () => JSON.stringify([reading('A', 3)]) });
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Load new readings' })).toHaveFocus());
});

it('keeps the last readings and says so when a refresh fails', async () => {
  vi.stubGlobal('fetch', feed());
  window.history.replaceState(null, '', '/?traffic=live');
  render(<Harness />);
  await screen.findByText('2 of 3 council readings have a usable value, time and position.');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  fireEvent.click(screen.getByRole('button', { name: 'Load new readings' }));
  expect(await screen.findByRole('alert', {}, AFTER_RETRY)).toHaveTextContent('these are the readings from the last time it did');
  expect(screen.getByText('2 of 3 council readings have a usable value, time and position.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Load new readings' })).toBeInTheDocument();
});

it('forgets the readings when traffic is switched off', async () => {
  vi.stubGlobal('fetch', feed());
  window.history.replaceState(null, '', '/?traffic=live');
  render(<Harness />);
  await screen.findByText('2 of 3 council readings have a usable value, time and position.');
  fireEvent.click(screen.getByLabelText('Live council readings'));
  expect(screen.queryByText(/council readings have a usable value/)).not.toBeInTheDocument();
  let answer;
  vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answer = resolve; })));
  fireEvent.click(screen.getByLabelText('Live council readings'));
  expect(await screen.findByText('Loading council traffic readings…')).toBeInTheDocument();
  answer({ ok: false });
});

it('asks a failed feed once more after a pause, saying nothing in between', async () => {
  vi.useFakeTimers();
  const fetch = down();
  vi.stubGlobal('fetch', fetch);
  render(<Harness />);
  fireEvent.click(screen.getByLabelText('Live council readings'));
  await wait(RETRY_PAUSE_MS - 1);
  // Each attempt asks for the sites and the readings.
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Loading council traffic readings…')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();

  await wait(1);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();

  // One automatic attempt only.
  await wait(60_000);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('shows the readings when the second attempt succeeds', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', down());
  render(<Harness />);
  fireEvent.click(screen.getByLabelText('Live council readings'));
  await wait(0);
  vi.stubGlobal('fetch', feed());
  await wait(RETRY_PAUSE_MS);
  expect(screen.getByText('2 of 3 council readings have a usable value, time and position.')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('asks again after a request that times out', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  vi.stubGlobal('fetch', fetch);
  render(<Harness />);
  fireEvent.click(screen.getByLabelText('Live council readings'));
  await wait(20_000);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  vi.stubGlobal('fetch', feed());
  await wait(RETRY_PAUSE_MS);
  expect(screen.getByText('2 of 3 council readings have a usable value, time and position.')).toBeInTheDocument();
});

it('does not ask again once traffic is switched off', async () => {
  vi.useFakeTimers();
  const fetch = down();
  vi.stubGlobal('fetch', fetch);
  render(<Harness />);
  fireEvent.click(screen.getByLabelText('Live council readings'));
  await wait(RETRY_PAUSE_MS / 2);
  fireEvent.click(screen.getByLabelText('Live council readings'));
  await wait(60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
