import { useEffect, useMemo, useState } from 'react';
import { describeFailure } from './apiError';
import { BACKEND_URL } from './config';

const WAKE_DELAY_MS = 4_000;
const TIMEOUT_MS = 15_000;
export const SERVER_WAKE_HINT = 'Waking the server. This can take up to a minute.';

export function useApiResource(path, failureMessage, { external = false, modelRequest = false } = {}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const url = path && (external ? path : BACKEND_URL + path);

  const request = useMemo(() => ({ url, attempt, failureMessage, modelRequest }), [
    url, attempt, failureMessage, modelRequest,
  ]);

  useEffect(() => {
    const { url, failureMessage, modelRequest } = request;
    if (!url) return;
    const controller = new AbortController();
    const publish = (state) => {
      if (!controller.signal.aborted) setResult({ request, state });
    };
    const wakeTimer = setTimeout(() => publish({ status: 'loading', waking: true }), WAKE_DELAY_MS);
    const timeout = setTimeout(() => {
      clearTimeout(wakeTimer);
      publish({ status: 'error', error: 'The server took too long to respond. Please try again.' });
      controller.abort();
    }, TIMEOUT_MS);

    async function fetchResource() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
          const error = modelRequest ? await describeFailure(response, failureMessage) : failureMessage;
          publish({ status: 'error', error });
          return;
        }
        try {
          const data = await response.json();
          publish({ status: 'ready', data });
        } catch {
          publish({ status: 'error', error: 'The server returned an unreadable response. Please try again.' });
        }
      } catch {
        publish({ status: 'error', error: failureMessage });
      } finally {
        clearTimeout(wakeTimer);
        clearTimeout(timeout);
      }
    }

    fetchResource();
    return () => {
      clearTimeout(wakeTimer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [request]);

  return {
    ...(result?.request === request ? result.state : { status: url ? 'loading' : 'idle' }),
    retry: () => setAttempt((current) => current + 1),
  };
}
