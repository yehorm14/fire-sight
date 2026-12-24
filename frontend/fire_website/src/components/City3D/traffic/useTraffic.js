import { useEffect, useState } from 'react';
import { loadTraffic } from './traffic';

const LOADING = { attempt: 0, status: 'loading', data: null, refreshFailed: false };

/**
 * The live traffic toggle (?traffic=1). One request each time it is switched on or retried. A new
 * request keeps the readings already shown until it has an answer, so that the button that asked
 * for it keeps keyboard focus and a failed refresh does not wipe a good list.
 */
export function useTraffic({ entry, update }) {
  const on = entry.traffic === '1';
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(LOADING);

  useEffect(() => {
    if (!on) return undefined;
    const controller = new AbortController();
    loadTraffic(controller.signal)
      .then((data) => setResult({ attempt, status: 'ready', data, refreshFailed: false }))
      .catch(() => {
        if (controller.signal.aborted) return;
        setResult((last) => (last.data
          ? { ...last, attempt, refreshFailed: true }
          : { attempt, status: 'error', data: null, refreshFailed: false }));
      });
    return () => controller.abort();
  }, [on, attempt]);

  // Switching off, or Back to a link without traffic, forgets the readings.
  useEffect(() => () => setResult(LOADING), [on]);

  const answered = result.attempt === attempt;
  const current = !on ? { status: 'idle', data: null } : result.data || answered ? result : { status: 'loading', data: null };
  return {
    on,
    status: current.status,
    data: current.data,
    mapState: current.data,
    refreshing: on && Boolean(result.data) && !answered,
    refreshFailed: on && Boolean(result.data) && answered && result.refreshFailed,
    setOn: (enabled) => update({ traffic: enabled ? '1' : null }),
    retry: () => setAttempt((count) => count + 1),
  };
}
