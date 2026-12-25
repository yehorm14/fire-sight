import { useEffect, useMemo, useState } from 'react';
import { describeFailure } from './apiError';
import { BACKEND_URL } from './config';

const WAKE_DELAY_MS = 4_000;
const TIMEOUT_MS = 15_000;
// The time limit is counted in steps, each started by the one before. While the page stands still, as in one
// long frame of the 3D map on a slow machine, no answer can be read, and that time then uses up one step.
// A single timer would be due when the page goes on, and throw away an answer that has already come.
const TIMEOUT_STEPS = 5;
// A sleeping Render API can take about a minute to start. Until this window has passed, a
// request to the backend that cannot reach it is retried with backoff instead of failing.
export const WAKE_WINDOW_MS = 90_000;
// Component tests set VITE_WAKE_WINDOW_MS to 0 so a failed request shows its error at once.
function defaultWakeWindowMs() {
  const configured = import.meta.env.VITE_WAKE_WINDOW_MS;
  const ms = Number(configured);
  return configured !== undefined && configured !== '' && Number.isFinite(ms) && ms >= 0 ? ms : WAKE_WINDOW_MS;
}
const RETRY_DELAYS_MS = [2_000, 4_000, 8_000];
const MAX_RETRY_DELAY_MS = 10_000;
// Allow the API's provider timeout (15 seconds) and the subsequent local fallback.
export const EXPLANATION_TIMEOUT_MS = 35_000;
export const SERVER_WAKE_HINT = 'Waking the server. This can take up to a minute.';
const UNREADABLE = 'The server returned an unreadable response. Please try again.';

class ResponseTooLarge extends Error {}

// Render's edge answers 502 or 504 while the service starts, and a 503 page that is not the
// API's own JSON. The API's 503 is a deliberate "model unavailable" answer and is not retried.
function isWakeResponse(response) {
  if (response.status === 502 || response.status === 504) return true;
  if (response.status !== 503) return false;
  const type = response.headers?.get?.('content-type') ?? '';
  return !type.includes('application/json');
}

function retryDelay(retryIndex) {
  return RETRY_DELAYS_MS[retryIndex] ?? MAX_RETRY_DELAY_MS;
}

/**
 * Read a JSON body without buffering more than `maxBytes`. A declared Content-Length over the
 * limit is refused before reading; otherwise the stream is read chunk by chunk and cancelled as
 * soon as the running total passes the limit, so a missing or false length header is still bounded.
 */
export async function readJsonWithin(response, maxBytes) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new ResponseTooLarge();
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new ResponseTooLarge();
    return JSON.parse(text);
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      reader.cancel().catch(() => {});
      throw new ResponseTooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function useApiResource(path, failureMessage, {
  external = false, modelRequest = false, timeoutMs = TIMEOUT_MS, maxBytes, tooLargeMessage,
  wakeWindowMs = external ? 0 : defaultWakeWindowMs(),
} = {}) {
  // Retries count per URL, so only a retry of the same request skips the HTTP cache.
  const [retries, setRetries] = useState({ url: null, count: 0 });
  const [result, setResult] = useState(null);
  const url = external ? path : path && BACKEND_URL !== null ? BACKEND_URL + path : null;
  const attempt = retries.url === url ? retries.count : 0;

  const request = useMemo(() => ({
    url, attempt, failureMessage, modelRequest, timeoutMs, maxBytes, tooLargeMessage, wakeWindowMs,
  }), [url, attempt, failureMessage, modelRequest, timeoutMs, maxBytes, tooLargeMessage, wakeWindowMs]);

  useEffect(() => {
    const { url, attempt, failureMessage, modelRequest, timeoutMs, maxBytes, tooLargeMessage, wakeWindowMs } = request;
    if (!url) return;
    let cancelled = false;
    let controller = null;
    const timers = new Set();
    const later = (fn, ms) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    };
    const clearTimers = () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
    const publish = (state) => {
      if (!cancelled) setResult({ request, state });
    };
    const startedAt = Date.now();
    let waking = false;
    let retryIndex = 0;

    // While the wake window is open, a failure to reach the server schedules another attempt and
    // keeps the wake hint showing; once it has passed, the failure is shown.
    const retryOrFail = (error) => {
      const remaining = wakeWindowMs - (Date.now() - startedAt);
      if (remaining > 0) {
        const delay = Math.min(retryDelay(retryIndex), remaining);
        retryIndex += 1;
        waking = true;
        publish({ status: 'loading', waking: true });
        later(() => fetchResource(true), delay);
        return;
      }
      publish({ status: 'error', error });
    };

    async function fetchResource(isWakeRetry) {
      if (cancelled) return;
      controller = new AbortController();
      const { signal } = controller;
      let timedOut = false;
      const wakeTimer = waking ? null : later(() => {
        waking = true;
        publish({ status: 'loading', waking: true });
      }, WAKE_DELAY_MS);
      let steps = TIMEOUT_STEPS;
      let timeout;
      const step = () => {
        if (steps > 0) {
          steps -= 1;
          timeout = later(step, timeoutMs / TIMEOUT_STEPS);
          return;
        }
        timedOut = true;
        controller.abort();
        done();
        retryOrFail('The server took too long to respond. Please try again.');
      };
      step();
      const done = () => {
        if (wakeTimer !== null) {
          clearTimeout(wakeTimer);
          timers.delete(wakeTimer);
        }
        clearTimeout(timeout);
        timers.delete(timeout);
      };
      try {
        // A retry revalidates with the server so a stale cached response is not reused.
        const response = await fetch(url, attempt || isWakeRetry
          ? { signal, cache: 'no-cache' }
          : { signal });
        if (cancelled || timedOut) return;
        if (!response.ok) {
          done();
          if (isWakeResponse(response)) {
            retryOrFail(failureMessage);
            return;
          }
          const error = modelRequest ? await describeFailure(response, failureMessage) : failureMessage;
          publish({ status: 'error', error });
          return;
        }
        try {
          const data = maxBytes ? await readJsonWithin(response, maxBytes) : await response.json();
          if (timedOut) return;
          publish({ status: 'ready', data });
        } catch (error) {
          // The timeout aborts a body that is still arriving; it has already been handled.
          if (cancelled || timedOut) return;
          const tooLarge = error instanceof ResponseTooLarge;
          publish({ status: 'error', error: tooLarge ? tooLargeMessage ?? 'The response was too large to load.' : UNREADABLE });
        }
      } catch {
        if (cancelled || timedOut) return;
        done();
        retryOrFail(failureMessage);
      } finally {
        done();
      }
    }

    fetchResource(false);
    return () => {
      cancelled = true;
      clearTimers();
      controller?.abort();
    };
  }, [request]);

  return {
    ...(result?.request === request ? result.state : { status: url ? 'loading' : 'idle' }),
    retry: () => setRetries((current) => ({ url, count: current.url === url ? current.count + 1 : 1 })),
  };
}
