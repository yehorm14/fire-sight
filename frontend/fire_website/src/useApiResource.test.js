import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { smoothness } from './smoothness/smoothness';
import { WAKE_WINDOW_MS, useApiResource } from './useApiResource';

const failure = 'Could not load the forecast.';
const ok = (data) => ({ ok: true, json: async () => data });

beforeEach(() => {
  // The shared test setup turns the cold-start window off; these tests exercise it.
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows a wake hint after four seconds and aborts an overdue external request', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('https://tiles.example/x', failure, { external: true }));
  const { signal } = fetch.mock.calls[0][1];

  expect(result.current).toMatchObject({ status: 'loading' });
  expect(result.current.waking).toBeUndefined();
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(result.current).toMatchObject({ status: 'error', error: expect.stringMatching(/too long/i) });
  expect(signal.aborted).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps retrying a sleeping API with backoff and shows the wake hint, not an error', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce({ ok: false, status: 502, headers: { get: () => 'text/html' } })
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(ok({ model_loaded: true }));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/api/status', failure));

  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  expect(fetch).toHaveBeenCalledTimes(3);
  await act(() => vi.advanceTimersByTimeAsync(8_000));
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(result.current).toMatchObject({ status: 'ready', data: { model_loaded: true } });
  expect(fetch.mock.calls[1][1]).toMatchObject({ cache: 'no-cache' });
});

it('shows the error only after the API has stayed unreachable for the wake window', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/api/status', failure));

  await act(() => vi.advanceTimersByTimeAsync(WAKE_WINDOW_MS - 5_000));
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(result.current).toMatchObject({ status: 'error', error: failure });
  const calls = fetch.mock.calls.length;
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(fetch).toHaveBeenCalledTimes(calls);
});

it('retries a request that times out while the API wakes', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn()
    .mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }))
    .mockResolvedValueOnce(ok('awake'));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/api/status', failure));

  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(result.current).toMatchObject({ status: 'ready', data: 'awake' });
});

it('retries, without an unreadable-response error, when the timeout cuts off a slow body', async () => {
  vi.useFakeTimers();
  const slowBody = (_url, { signal }) => Promise.resolve({
    ok: true,
    json: () => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }),
  });
  const fetch = vi.fn().mockImplementationOnce(slowBody).mockResolvedValueOnce(ok('awake'));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/api/status', failure));

  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(result.current).toMatchObject({ status: 'ready', data: 'awake' });
});

it('reads an answer that came while the page stood still for longer than the time limit', async () => {
  const soon = (value) => new Promise((resolve) => { setTimeout(() => resolve(value), 10); });
  vi.stubGlobal('fetch', vi.fn((url, { signal }) => soon({
    ok: true,
    json: async () => {
      await soon();
      signal.throwIfAborted();
      return { tallest: ['A'] };
    },
  })));
  const { result } = renderHook(() => useApiResource('/data/ward.json', failure, { external: true, timeoutMs: 500 }));

  // One long frame of the 3D map does this on a slow machine: no timer runs and no answer is read.
  const thaw = performance.now() + 600;
  while (performance.now() < thaw);
  await waitFor(() => expect(result.current.status).not.toBe('loading'));
  expect(result.current).toMatchObject({ status: 'ready', data: { tallest: ['A'] } });
});

it('does not retry the API\'s own 503, which means model data is unavailable', async () => {
  const fetch = vi.fn().mockResolvedValue({
    ok: false, status: 503, headers: { get: () => 'application/json' }, json: async () => ({ detail: {} }),
  });
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/api/status', failure, { modelRequest: true }));

  await waitFor(() => expect(result.current.error).toBe('Model data is unavailable. Try again later.'));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('stops retrying when the component unmounts', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
  vi.stubGlobal('fetch', fetch);
  const { unmount } = renderHook(() => useApiResource('/api/status', failure));

  await act(() => vi.advanceTimersByTimeAsync(0));
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('aborts on a path change and unmount, ignoring a stale result', async () => {
  let resolveFirst;
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
    .mockResolvedValueOnce(ok('second result'));
  vi.stubGlobal('fetch', fetch);
  const { result, rerender, unmount } = renderHook(({ path }) => useApiResource(path, failure), {
    initialProps: { path: '/first' },
  });

  rerender({ path: '/second' });
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await waitFor(() => expect(result.current.data).toBe('second result'));
  await act(async () => resolveFirst(ok('stale result')));
  expect(result.current.data).toBe('second result');
  unmount();
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
});

it('shows a friendly parse error and recovers on retry', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError("Unexpected token '<'"); } })
    .mockResolvedValueOnce(ok({ model_loaded: true }));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/api/status', failure));

  await waitFor(() => expect(result.current.error).toBe('The server returned an unreadable response. Please try again.'));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', data: { model_loaded: true } }));
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('revalidates only a retried URL and uses the normal cache after the URL changes', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce(ok('retried'))
    .mockResolvedValueOnce(ok('next'));
  vi.stubGlobal('fetch', fetch);
  const { result, rerender } = renderHook(({ path }) => useApiResource(path, failure, { external: true }), {
    initialProps: { path: '/first' },
  });

  await waitFor(() => expect(result.current.status).toBe('error'));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.data).toBe('retried'));
  expect(fetch.mock.calls[1][1]).toMatchObject({ cache: 'no-cache' });

  rerender({ path: '/second' });
  await waitFor(() => expect(result.current.data).toBe('next'));
  expect(fetch.mock.calls[2][1].cache).toBeUndefined();
});

it('tells how long a visitor waited for the server, with its waking up, and nothing about other files', async () => {
  vi.useFakeTimers();
  const answered = vi.spyOn(smoothness, 'serverAnswered');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(ok({})));
  renderHook(() => useApiResource('/api/status', failure));
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(answered.mock.calls).toEqual([[2_000]]);
  renderHook(() => useApiResource('/data/fires.json', failure, { external: true }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(answered).toHaveBeenCalledTimes(1);
  answered.mockRestore();
});
