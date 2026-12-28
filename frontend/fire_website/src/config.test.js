import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAP_BASEMAP', '');
});

afterEach(() => vi.unstubAllEnvs());

it('shows streets and names unless the deployment asks for boundaries only', async () => {
  expect((await import('./config')).MAP_BASEMAP_ENABLED).toBe(true);
  vi.resetModules();
  vi.stubEnv('VITE_MAP_BASEMAP', 'boundaries');
  expect((await import('./config')).MAP_BASEMAP_ENABLED).toBe(false);
});

it('leaves the backend unconfigured when a production build has no URL', async () => {
  vi.stubEnv('PROD', true);
  vi.stubEnv('VITE_BACKEND_URL', '   ');
  const config = await import('./config');
  expect(config.BACKEND_URL).toBeNull();
});

it('accepts an explicit same-origin backend URL in production', async () => {
  vi.stubEnv('PROD', true);
  vi.stubEnv('VITE_BACKEND_URL', '/');
  const config = await import('./config');
  expect(config.BACKEND_URL).toBe('');
});
