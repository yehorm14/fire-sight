/** @vitest-environment node */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import dashboard from '../../../../monitoring/grafana/map.json';
import { NUMBERS, POST, readReport } from '../../api/smoothness.js';

const VISIT = {
  kind: 'visit', screen: 'phone', browser: 'safari', map: 'ready', ready_ms: 2300, fps: 58, layers: ['terrain'], errors: ['TypeError: no tiles'],
};
const post = (body, headers = {}) => POST(new Request('https://site.example/api/smoothness', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { origin: 'https://site.example', host: 'site.example', ...headers },
}));

beforeEach(() => {
  vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://store.example/otlp');
  vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'Authorization=Basic%20secret');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('hands a visit on as one line, and each failure as a line of its own', async () => {
  expect((await post(VISIT)).status).toBe(204);
  const [url, { headers, body }] = fetch.mock.calls[0];
  expect(url).toBe('https://store.example/otlp/v1/logs');
  expect(headers.Authorization).toBe('Basic secret');
  const lines = JSON.parse(body).resourceLogs[0].scopeLogs[0].logRecords;
  expect(lines.map((line) => line.body.stringValue)).toEqual(['visit', 'Layer did not load: terrain', 'TypeError: no tiles']);
  expect(lines[0].attributes).toContainEqual({ key: 'ready_ms', value: { stringValue: '2300' } });
});

it.each([
  ['not JSON', '{'],
  ['nothing', 'null'],
  ['a browser it does not know', { ...VISIT, browser: 'x'.repeat(50) }],
  ['a number that is none', { ...VISIT, ready_ms: '2300' }],
  ['a number out of reach', { ...VISIT, ready_ms: -1 }],
  ['a layer that is a sentence', { ...VISIT, layers: ['call this number'] }],
  ['too many errors', { ...VISIT, errors: Array(6).fill('x') }],
])('refuses %s', async (_, body) => {
  expect((await post(body)).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it('takes out what does not print, so that nobody can forge a line or turn the text around', async () => {
  await post({ ...VISIT, errors: ['Error: no\n2026-12-31 fake\u001b[31m\u202e\u0000'] });
  const lines = JSON.parse(fetch.mock.calls[0][1].body).resourceLogs[0].scopeLogs[0].logRecords;
  expect(lines.at(-1).body.stringValue).toBe('Error: no 2026-12-31 fake [31m  ');
});

it('leaves out what the page never sends', () => {
  expect(readReport(JSON.stringify({ ...VISIT, name: 'Ada' })).visit).not.toHaveProperty('name');
});

it.each([[{ origin: 'https://other.example' }], [{ origin: 'null' }]])('refuses other sites: %o', async (headers) => {
  expect((await post(VISIT, headers)).status).toBe(403);
});

it('refuses a report that is too long', async () => {
  expect((await post(`"${'x'.repeat(5000)}"`)).status).toBe(413);
});

it('sends nothing without a key', async () => {
  vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', '');
  expect((await post(VISIT)).status).toBe(204);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [async () => new Response(null, { status: 401 }), '401'],
  [async () => { throw new TypeError('secret'); }, 'TypeError'],
])('does not trouble the page when the store fails, and never logs the key', async (failing, said) => {
  fetch.mockImplementation(failing);
  expect((await post(VISIT)).status).toBe(204);
  expect(console.warn).toHaveBeenCalledExactlyOnceWith(`smoothness report not stored: ${said}`);
});

it('sends every number that the dashboard shows', () => {
  const shown = dashboard.panels.flatMap(({ targets }) => targets).flatMap(({ expr }) => expr.match(/(?<=unwrap )\w+/g) ?? []);
  expect(shown).toContain('ready_ms');
  expect(NUMBERS).toEqual(expect.arrayContaining([...new Set(shown)]));
});
