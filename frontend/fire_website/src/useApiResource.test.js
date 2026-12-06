import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useApiResource } from './useApiResource';

const failure = 'Could not load the forecast.';
const ok = (data) => ({ ok: true, json: async () => data });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows a wake hint after four seconds and aborts an overdue request', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useApiResource('/forecast', failure));
  const { signal } = fetch.mock.calls[0][1];

  expect(result.current).toMatchObject({ status: 'loading' });
  expect(result.current.waking).toBeUndefined();
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  expect(result.current).toMatchObject({ status: 'loading', waking: true });
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(result.current).toMatchObject({ status: 'error', error: expect.stringMatching(/too long/i) });
  expect(signal.aborted).toBe(true);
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
