import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAP_BASEMAP', '');
  vi.stubEnv('VITE_MAP_TILE_URL', '');
  vi.stubEnv('VITE_MAP_TILE_ATTRIBUTION', '');
});

afterEach(() => vi.unstubAllEnvs());

it('defaults to the paired vector basemap styles', async () => {
  const config = await import('./config');
  expect(config.MAP_BASEMAP_ENABLED).toBe(true);
  expect(config.MAP_TILE_URL).toBeNull();
  expect(config.MAP_TILE_CONFIG_INCOMPLETE).toBe(false);
});

it('uses configured tiles only when provider attribution is set', async () => {
  vi.stubEnv('VITE_MAP_TILE_URL', '/fixtures/tiles/{z}/{x}/{y}.png');
  vi.stubEnv('VITE_MAP_TILE_ATTRIBUTION', 'Local tile fixture');
  const config = await import('./config');
  expect(config.MAP_TILE_URL).toBe('/fixtures/tiles/{z}/{x}/{y}.png');
  expect(config.MAP_TILE_ATTRIBUTION).toBe('Local tile fixture');
  expect(config.MAP_TILE_CONFIG_INCOMPLETE).toBe(false);
});

it('disables tiles for an incomplete provider override', async () => {
  vi.stubEnv('VITE_MAP_TILE_URL', '/fixtures/tiles/{z}/{x}/{y}.png');
  const config = await import('./config');
  expect(config.MAP_TILE_URL).toBeNull();
  expect(config.MAP_TILE_CONFIG_INCOMPLETE).toBe(true);
});

it('lets the boundaries-only setting override custom tiles', async () => {
  vi.stubEnv('VITE_MAP_BASEMAP', 'boundaries');
  vi.stubEnv('VITE_MAP_TILE_URL', '/fixtures/tiles/{z}/{x}/{y}.png');
  vi.stubEnv('VITE_MAP_TILE_ATTRIBUTION', 'Local tile fixture');
  const config = await import('./config');
  expect(config.MAP_TILE_URL).toBeNull();
  expect(config.MAP_TILE_CONFIG_INCOMPLETE).toBe(false);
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
