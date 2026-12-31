import { expect, it } from 'vitest';
import { createVercelConfig } from './csp-config.mjs';
import { headersFor } from './scripts/serve-dist.mjs';

const COUNCIL = 'https://api.glasgow.gov.uk/traffic/v1/movement/';

const FLOODS = ['https://environment.data.gov.uk/spatialdata/flood-map-for-planning-flood-zones/wms', 'https://datamap.gov.wales/geoserver/ows', 'https://map.sepa.org.uk/server/rest/services/Open/Flood_Maps/MapServer/export', 'https://environment.data.gov.uk/flood-monitoring/id/'];

const directives = (values, options) => {
  const setup = createVercelConfig(values, options);
  const policy = setup.headers[0].headers.find(({ key }) => key === 'Content-Security-Policy').value;
  return new Map(policy.split('; ').map((rule) => {
    const [key, ...sources] = rule.split(' ');
    return [key, sources];
  }));
};

it('allows exact active origins and keeps executable assets same-origin', () => {
  const rules = directives({
    VITE_BACKEND_URL: 'https://api.example.test/backend/',
  });

  expect(rules.get('default-src')).toEqual(["'self'"]);
  expect(rules.get('script-src')).toEqual(["'self'"]);
  expect(rules.get('worker-src')).toEqual(["'self'"]);
  expect(rules.get('font-src')).toEqual(["'self'"]);
  expect(rules.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
  expect(rules.get('connect-src')).toEqual([
    "'self'", 'https://api.example.test', 'https://tiles.openfreemap.org', COUNCIL, ...FLOODS,
  ]);
  expect(rules.get('img-src')).toEqual(["'self'", 'data:', 'blob:', 'https://tiles.openfreemap.org']);
  for (const key of ['frame-ancestors', 'base-uri', 'form-action', 'object-src']) {
    expect(rules.get(key)).toEqual(["'none'"]);
  }
});

it.each([{}, { VITE_MAP_BASEMAP: 'boundaries' }])('allows the council traffic feed by its path only, for connections only', (values) => {
  const rules = directives(values);
  expect(rules.get('connect-src').filter((source) => source.includes('glasgow'))).toEqual([COUNCIL]);
  for (const [directive, sources] of rules) {
    if (directive !== 'connect-src') expect(sources.join(' ')).not.toContain('glasgow');
  }
});

it('allows no street map where the deployment shows ward boundaries only', () => {
  const rules = directives({ VITE_MAP_BASEMAP: 'boundaries', VITE_BACKEND_URL: '/api-prefix' });
  expect(rules.get('connect-src')).toEqual(["'self'", COUNCIL, ...FLOODS]);
  expect(rules.get('img-src')).toEqual(["'self'", 'data:', 'blob:']);
});

it.each([
  'http://localhost:8000', 'http://api.example.test', 'https://*.example.test',
  'https://user:fixture@example.test', 'not a url', '//api.example.test',
  'https://wrong!host.example', 'https://underscored_label.example', 'https://abc.example:0',
  'https://93.184.215.14',

])('rejects an invalid production backend value without repeating it', (value) => {
  expect(() => directives({ VITE_BACKEND_URL: value })).toThrow(/^VITE_BACKEND_URL must/);
  expect(() => directives({ VITE_BACKEND_URL: value })).not.toThrow(value);
});

it('permits HTTP loopback only when explicitly simulating the production policy locally', () => {
  const rules = directives({ VITE_BACKEND_URL: 'http://127.0.0.1:8000' }, { allowLoopbackHttp: true });
  expect(rules.get('connect-src')).toContain('http://127.0.0.1:8000');
  expect(() => directives({ VITE_BACKEND_URL: 'http://api.example.test' }, { allowLoopbackHttp: true })).toThrow();
});

it('uses the hardened install command and sets security headers on every route', () => {
  const config = createVercelConfig({});
  expect(config).toMatchObject({
    framework: 'vite', installCommand: 'npm ci --ignore-scripts', buildCommand: 'npm run build', outputDirectory: 'dist',
  });
  expect(config.headers[0]).toMatchObject({
    source: '/(.*)',
    headers: expect.arrayContaining([
      { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'geolocation=(), camera=(), microphone=()' },
    ]),
  });
});

it('has the 3D data files revalidated, and leaves other paths to the platform', () => {
  const cacheFor = (path) => headersFor(createVercelConfig({}), path)
    .filter(({ key }) => key === 'Cache-Control').map(({ value }) => value);

  for (const path of ['/data/city3d/wards.geojson', '/data/city3d/buildings/14/7998/5108.pbf', '/data/city3d/terrain.json']) {
    expect(cacheFor(path)).toEqual(['public, max-age=0, must-revalidate']);
  }
  for (const path of ['/', '/assets/index-abc.js', '/data/wards.geojson']) expect(cacheFor(path)).toEqual([]);
});

it('uses canonical punycode hostnames in CSP', () => {
  const rules = directives({ VITE_BACKEND_URL: 'https://bücher.example/api' });
  expect(rules.get('connect-src')).toContain('https://xn--bcher-kva.example');
});
