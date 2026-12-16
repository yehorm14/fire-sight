import { useEffect, useMemo, useState } from 'react';
import { describeFailure } from './apiError';
import { BACKEND_URL } from './config';

const WAKE_DELAY_MS = 4_000;
const TIMEOUT_MS = 15_000;
// Allow the API's provider timeout (15 seconds) and the subsequent local fallback.
export const EXPLANATION_TIMEOUT_MS = 35_000;
export const SERVER_WAKE_HINT = 'Waking the server. This can take up to a minute.';
const UNREADABLE = 'The server returned an unreadable response. Please try again.';

class ResponseTooLarge extends Error {}

/**
 * Read a JSON body without buffering more than `maxBytes`. A declared Content-Length over the
 * limit is refused before reading; otherwise the stream is read chunk by chunk and cancelled as
 * soon as the running total passes the limit, so a missing or false length header is still bounded.
 */
async function readJsonWithin(response, maxBytes) {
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
} = {}) {
  // Retries count per URL, so only a retry of the same request skips the HTTP cache.
  const [retries, setRetries] = useState({ url: null, count: 0 });
  const [result, setResult] = useState(null);
  const url = external ? path : path && BACKEND_URL !== null ? BACKEND_URL + path : null;
  const attempt = retries.url === url ? retries.count : 0;

  const request = useMemo(() => ({ url, attempt, failureMessage, modelRequest, timeoutMs, maxBytes, tooLargeMessage }), [
    url, attempt, failureMessage, modelRequest, timeoutMs, maxBytes, tooLargeMessage,
  ]);

  useEffect(() => {
    const { url, attempt, failureMessage, modelRequest, timeoutMs, maxBytes, tooLargeMessage } = request;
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
    }, timeoutMs);

    async function fetchResource() {
      try {
        // A retry revalidates with the server so a stale cached response is not reused.
        const response = await fetch(url, attempt
          ? { signal: controller.signal, cache: 'no-cache' }
          : { signal: controller.signal });
        if (!response.ok) {
          const error = modelRequest ? await describeFailure(response, failureMessage) : failureMessage;
          publish({ status: 'error', error });
          return;
        }
        try {
          const data = maxBytes ? await readJsonWithin(response, maxBytes) : await response.json();
          publish({ status: 'ready', data });
        } catch (error) {
          const tooLarge = error instanceof ResponseTooLarge;
          publish({ status: 'error', error: tooLarge ? tooLargeMessage ?? 'The response was too large to load.' : UNREADABLE });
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
    retry: () => setRetries((current) => ({ url, count: current.url === url ? current.count + 1 : 1 })),
  };
}
