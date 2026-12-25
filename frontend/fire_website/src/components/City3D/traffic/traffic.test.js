import { afterEach, describe, expect, it, vi } from 'vitest';
import { age, joinTraffic, loadTraffic, timeRange } from './traffic';

const site = (siteId, long = '-4.25', lat = '55.86', description = siteId + ' street') => ({ siteId, from: { description, long, lat } });
const reading = (groupKey, value, time = '2026-12-22T19:05:11') => ({ groupKey, time, measurements: { flow: [{ value }] } });
const answer = (sites, readings) => vi.fn(async (url) => ({ ok: true, text: async () => JSON.stringify(url.endsWith('sites') ? sites : readings) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('joinTraffic', () => {
  it('matches detectors whatever the letter case and keeps a zero reading', () => {
    const { features, total } = joinTraffic([site('GA1_A'), site('GA1_B')], [reading('ga1_a', 829), reading('GA1_B', 0)]);
    expect(features.map(({ properties }) => [properties.id, properties.flow])).toEqual([['GA1_A', 829], ['GA1_B', 0]]);
    expect(features[0].geometry.coordinates).toEqual([-4.25, 55.86]);
    expect(total).toBe(2);
  });

  it('leaves out and counts readings without a position, a site, a value or a time', () => {
    const { features, total } = joinTraffic(
      [site('A', '', ''), site('B'), site('C'), site('NO_READING'), site('FAR', '2.35', '48.85'), site('JUNK', '-4.25abc'), site('T'), null],
      [reading('A', 5), reading('B', undefined), reading('C', -1), reading('UNKNOWN', 5), reading('FAR', 5),
        reading('JUNK', 5), reading('T', 5, 'yesterday'), null, reading('B', '5')],
    );
    expect(features).toEqual([]);
    expect(total).toBe(9);
  });

  it('treats an absurd flow as unusable and counts it among the readings', () => {
    const { features, total } = joinTraffic([site('A'), site('B')], [reading('A', 100_000), reading('B', 1e308)]);
    expect(features.map(({ properties }) => properties.id)).toEqual(['A']);
    expect(total).toBe(2);
  });

  it('keeps the newest reading of a detector', () => {
    const { features, total } = joinTraffic([site('A')], [reading('A', 1, '2026-12-22T19:05:12'), reading('a', 2)]);
    expect(features.map(({ properties }) => properties.flow)).toEqual([1]);
    // The superseded reading is not one that could not be placed.
    expect(total).toBe(1);
  });

  it('shortens feed text and strips control and direction characters', () => {
    const { features } = joinTraffic([site('A', '-4.25', '55.86', `Hope\u202e\n <b>St</b>${'x'.repeat(200)}`)], [reading('A', 1)]);
    const { name } = features[0].properties;
    expect(name.startsWith('Hope <b>St</b>x')).toBe(true);
    expect(name).toHaveLength(80);
  });
});

it('leaves out a row whose time is not text without losing the rest of the feed', () => {
  const { features, total } = joinTraffic(
    [site('A'), site('B')],
    [reading('A', 1), reading('B', 2, ['2026-12-22T19:05:11'])],
  );
  expect(features.map(({ properties }) => properties.id)).toEqual(['A']);
  expect(total).toBe(2);
});

it('gives no age for a time well ahead of the clock', () => {
  const now = Date.parse('2026-12-22T19:05:00Z');
  expect(age('2099-12-23T13:40:11', now)).toBeNull();
  expect(age('2026-12-22T20:05:00', now)).toBeNull();
  expect(age('2026-12-22T19:07:00', now)).toBe('under a minute');
});

it('reports the oldest and newest times, and their age from UTC', () => {
  const traffic = joinTraffic([site('A'), site('B')], [reading('A', 1, '2026-12-22T19:05:12'), reading('B', 1)]);
  expect(timeRange(traffic)).toEqual(['2026-12-22T19:05:11', '2026-12-22T19:05:12']);
  expect(age('2026-12-22T19:05:12', Date.parse('2026-12-22T19:06:12Z'))).toBe('1 minute');
  expect(age('2026-12-22T19:05:12', Date.parse('2026-12-22T22:05:12Z'))).toBe('3 hours');
});

it('fails instead of showing an empty or broken feed', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => '[]' })));
  await expect(loadTraffic()).rejects.toThrow('no current readings');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => '{"message":"no"}' })));
  await expect(loadTraffic()).rejects.toThrow('unexpected');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  await expect(loadTraffic()).rejects.toThrow('did not answer');
});

it('asks only the two council addresses, without credentials or redirects', async () => {
  const fetch = answer([site('A')], [reading('A', 1)]);
  vi.stubGlobal('fetch', fetch);
  await loadTraffic();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://api.glasgow.gov.uk/traffic/v1/movement/sites', 'https://api.glasgow.gov.uk/traffic/v1/movement/now',
  ]);
  expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
});

it('gives up on a feed that does not answer', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  })));
  const rejected = expect(loadTraffic()).rejects.toThrow('aborted');
  await vi.advanceTimersByTimeAsync(20_000);
  await rejected;
});

it('refuses a feed that declares or sends more than the size limit', async () => {
  const huge = (headers, chunks) => ({
    ok: true,
    headers: new Headers(headers),
    body: new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk));
        controller.close();
      },
    }),
  });
  vi.stubGlobal('fetch', vi.fn(async () => huge({ 'content-length': '5000000' }, [])));
  await expect(loadTraffic()).rejects.toThrow();
  // No declared length: the stream is cut off once it passes the limit.
  vi.stubGlobal('fetch', vi.fn(async () => huge({}, [new Uint8Array(3_000_000), new Uint8Array(3_000_000)])));
  await expect(loadTraffic()).rejects.toThrow();
});

// Each request answers only when `deliver` is called, and is refused if it has been aborted by then.
const held = () => {
  const waiting = [];
  vi.stubGlobal('fetch', vi.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    const body = url.endsWith('sites') ? [site('A')] : [reading('A', 1)];
    waiting.push(() => resolve({ ok: true, text: async () => JSON.stringify(body) }));
  })));
  return () => waiting.forEach((answerNow) => answerNow());
};

it('reads an answer that came while the page stood still for longer than the time limit', async () => {
  vi.useFakeTimers();
  const deliver = held();
  const loaded = expect(loadTraffic()).resolves.toMatchObject({ total: 1 });
  // After one long frame of the 3D map, only the timer already waiting runs before the answer is read.
  vi.advanceTimersToNextTimer();
  deliver();
  await loaded;
});

it('gives up on a feed that never answers after 20 seconds, and leaves no timer behind', async () => {
  vi.useFakeTimers();
  held();
  let failed = false;
  const refused = expect(loadTraffic().finally(() => { failed = true; })).rejects.toThrow('abort');
  await vi.advanceTimersByTimeAsync(19_999);
  expect(failed).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await refused;
  expect(vi.getTimerCount()).toBe(0);
});
