import { env } from 'node:process';

const MOST_BYTES = 4_096;
const TIMEOUT_MS = 4_000;
const CHOICES = {
  kind: ['visit', 'more'],
  screen: ['phone', 'large'],
  browser: ['chrome', 'edge', 'firefox', 'safari', 'other'],
  map: ['loading', 'ready', 'failed', 'lost', 'unsupported'],
};
export const NUMBERS = ['first_ms', 'ready_ms', 'fps', 'longest_frame_ms', 'press_ms', 'server_ms', 'server_failed'];
const LARGEST = 3_600_000;
const LAYER = /^[\w-]{1,40}$/;
/** Line ends, colour codes, signs that turn text around, and halves of characters. */
const UNPRINTABLE = /\p{C}/gu;

const attributes = (values) => Object.entries(values).map(([key, value]) => ({ key, value: { stringValue: String(value) } }));
const listOf = (value, most, fits) => Array.isArray(value) && value.length <= most && value.every((item) => typeof item === 'string' && fits(item));

/** The report with nothing in it but what the page sends, or null. Anyone can post here, so nothing else passes. */
export function readReport(text) {
  let sent;
  try {
    sent = JSON.parse(text);
  } catch {
    return null;
  }
  if (sent === null || typeof sent !== 'object') return null;
  const visit = {};
  for (const [name, choices] of Object.entries(CHOICES)) {
    if (!choices.includes(sent[name])) return null;
    visit[name] = sent[name];
  }
  for (const name of NUMBERS) {
    if (sent[name] === undefined) continue;
    if (!Number.isInteger(sent[name]) || sent[name] < 0 || sent[name] > LARGEST) return null;
    visit[name] = sent[name];
  }
  const { layers, errors } = sent;
  if (!listOf(layers, 40, (item) => LAYER.test(item)) || !listOf(errors, 5, (item) => item.length <= 200)) return null;
  return { visit, layers, errors: errors.map((error) => error.replace(UNPRINTABLE, ' ')) };
}

/** The report as OTLP log lines: one for the visit, and one for each thing that failed. */
export function logLines({ visit, layers, errors }, now) {
  const line = (body, values) => ({ timeUnixNano: `${now}000000`, body: { stringValue: body }, attributes: attributes(values) });
  const { screen, browser } = visit;
  return {
    resourceLogs: [{
      resource: { attributes: attributes({ 'service.name': 'fire-sight-map' }) },
      scopeLogs: [{
        logRecords: [
          line('visit', visit),
          ...layers.map((layer) => line(`Layer did not load: ${layer}`, { kind: 'layer', layer, screen, browser })),
          ...errors.map((error) => line(error, { kind: 'error', screen, browser })),
        ],
      }],
    }],
  };
}

function storeFrom({ OTEL_EXPORTER_OTLP_ENDPOINT: endpoint, OTEL_EXPORTER_OTLP_HEADERS: headers }) {
  const [, key] = headers?.trim().replace(/^"|"$/g, '').match(/^Authorization=(.+)$/i) ?? [];
  if (!endpoint || !key) return null;
  return { url: `${endpoint.trim().replace(/^"|"$/g, '').replace(/\/+$/, '')}/v1/logs`, key: decodeURIComponent(key) };
}

/** Takes the page's report on how smooth a visit was and hands it to Grafana Cloud. Keeps nothing itself. */
export async function POST(request) {
  const answer = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  const from = request.headers.get('origin');
  if (!URL.canParse(from) || new URL(from).host !== request.headers.get('host')) return answer(403);
  if (Number(request.headers.get('content-length')) > MOST_BYTES) return answer(413);
  const text = await request.text();
  if (text.length > MOST_BYTES) return answer(413);
  const report = readReport(text);
  if (!report) return answer(400);
  const store = storeFrom(env);
  if (!store) return answer(204);
  try {
    const { ok, status } = await fetch(store.url, {
      method: 'POST',
      headers: { Authorization: store.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(logLines(report, Date.now())),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!ok) console.warn(`smoothness report not stored: ${status}`);
  } catch (error) {
    console.warn(`smoothness report not stored: ${error.name}`);
  }
  return answer(204);
}
