import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVercelConfig } from '../csp-config.mjs';
import { createDistServer, headersFor, resolveAsset } from './serve-dist.mjs';
import packageJson from '../package.json' with { type: 'json' };

const config = createVercelConfig(
  { VITE_BACKEND_URL: 'http://localhost:18692' },
  { allowLoopbackHttp: true },
);

describe('serving dist/ for the browser checks', () => {
  const root = mkdtempSync(join(tmpdir(), 'dist-'));
  let server;
  let base;
  beforeAll(async () => {
    writeFileSync(join(root, 'index.html'), '<!doctype html><title>t</title>');
    writeFileSync(join(root, 'statement.pdf'), '%PDF-1.7');
    server = createDistServer({ root, config });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => new Promise((done) => server.close(done)));

  it('sends the Vercel security headers, including the CSP for the local API', async () => {
    const response = await fetch(`${base}/?ward=S13002975`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain('connect-src \'self\' http://localhost:18692');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(headersFor(config, '/assets/x.js').map(({ key }) => key)).toContain('Content-Security-Policy');
  });

  it('serves a hosted PDF as a PDF, under the same headers', async () => {
    const response = await fetch(`${base}/statement.pdf`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-security-policy')).toContain("object-src 'none'");
    expect(await response.text()).toBe('%PDF-1.7');
  });

  it('has 3D data revalidated and answers 304 while the file is unchanged', async () => {
    mkdirSync(join(root, 'data/city3d'), { recursive: true });
    writeFileSync(join(root, 'data/city3d/wards.geojson'), '{}');
    const first = await fetch(`${base}/data/city3d/wards.geojson`);
    expect(first.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    const again = await fetch(`${base}/data/city3d/wards.geojson`, { headers: { 'If-None-Match': first.headers.get('etag') } });
    expect(again.status).toBe(304);
    writeFileSync(join(root, 'data/city3d/wards.geojson'), '{"type":1}');
    const changed = await fetch(`${base}/data/city3d/wards.geojson`, { headers: { 'If-None-Match': first.headers.get('etag') } });
    expect(changed.status).toBe(200);
  });

  it('serves the page of a folder, as Vercel does', async () => {
    mkdirSync(join(root, 'predictions'), { recursive: true });
    writeFileSync(join(root, 'predictions/index.html'), '<!doctype html><title>p</title>');
    expect(await (await fetch(`${base}/predictions/?nation=scotland`)).text()).toContain('<title>p</title>');
    expect((await fetch(`${base}/assets/`)).status).toBe(404);
  });

  it('never serves files outside dist/', async () => {
    expect(resolveAsset(root, '/../package.json')).toBeNull();
    expect(resolveAsset(root, '/%2e%2e/package.json')).toBeNull();
    expect((await fetch(`${base}/%2e%2e%2fpackage.json`)).status).toBe(404);
    expect((await fetch(`${base}/missing.js`)).status).toBe(404);
  });
});

it('pins Playwright and exposes the map check as an npm script', () => {
  expect(packageJson.devDependencies.playwright).toMatch(/^\d+\.\d+\.\d+$/);
  expect(packageJson.scripts['check:city3d']).toBe('node scripts/check-city3d.mjs');
});
