import { expect, it } from 'vitest';
import { createVercelConfig } from './csp-config.mjs';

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
    VITE_EVENTS_API_URL: 'https://events.example.test:444/events?category=fires',
  });

  expect(rules.get('default-src')).toEqual(["'self'"]);
  expect(rules.get('script-src')).toEqual(["'self'"]);
  expect(rules.get('worker-src')).toEqual(["'self'"]);
  expect(rules.get('font-src')).toEqual(["'self'"]);
  expect(rules.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
  expect(rules.get('connect-src')).toEqual([
    "'self'", 'https://api.example.test', 'https://events.example.test:444', 'https://tiles.openfreemap.org',
  ]);
  expect(rules.get('img-src')).toEqual(["'self'", 'data:', 'blob:', 'https://tiles.openfreemap.org']);
  for (const key of ['frame-ancestors', 'base-uri', 'form-action', 'object-src']) {
    expect(rules.get(key)).toEqual(["'none'"]);
  }
});

it('allows the Leaflet raster subdomains only for images and keeps the Night provider', () => {
  const rules = directives({
    VITE_BACKEND_URL: '/',
    VITE_MAP_TILE_URL: 'https://{s}.tiles.example.test/{z}/{x}/{y}.png',
    VITE_MAP_TILE_ATTRIBUTION: 'Example',
  });

  expect(rules.get('img-src')).toEqual([
    "'self'", 'data:', 'blob:', 'https://tiles.openfreemap.org',
    'https://a.tiles.example.test', 'https://b.tiles.example.test', 'https://c.tiles.example.test',
  ]);
  expect(rules.get('connect-src')).toEqual(["'self'", 'https://tiles.openfreemap.org']);
});

it.each([
  { VITE_MAP_BASEMAP: 'boundaries', VITE_MAP_TILE_URL: 'ignored', VITE_MAP_TILE_ATTRIBUTION: 'Example' },
  { VITE_MAP_TILE_URL: 'https://tiles.example.test/{z}/{x}/{y}.png' },
  { VITE_MAP_TILE_ATTRIBUTION: 'Example' },
])('excludes inactive tiles and a demo-overridden feed', (mapSettings) => {
  const rules = directives({
    ...mapSettings,
    VITE_BACKEND_URL: '/api-prefix',
    VITE_EVENTS_DEMO: 'true',
    VITE_EVENTS_API_URL: 'https://events.example.test/feed',
  });

  expect(rules.get('connect-src')).toEqual(["'self'"]);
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

it('preserves the Vite build and sends all four headers on every route', () => {
  const config = createVercelConfig({});
  expect(config).toMatchObject({
    framework: 'vite', installCommand: 'npm ci', buildCommand: 'npm run build', outputDirectory: 'dist',
  });
  expect(config.headers[0]).toMatchObject({
    source: '/(.*)',
    headers: expect.arrayContaining([
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'geolocation=(), camera=(), microphone=()' },
    ]),
  });
});


it('uses canonical punycode hostnames in CSP', () => {
  const rules = directives({
    VITE_BACKEND_URL: 'https://bücher.example/api',
    VITE_EVENTS_API_URL: 'https://events.example./feed',
  });
  expect(rules.get('connect-src')).toContain('https://xn--bcher-kva.example');
  expect(rules.get('connect-src')).toContain('https://events.example.');
});
