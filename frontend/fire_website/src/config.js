import { tileSubdomains } from './mapTileSubdomains.mjs';

// Single place for runtime configuration. Set these in .env.local (see ../.env.example).
const stripTrailingSlash = (url) => url.replace(/\/+$/, '');

const configuredBackend = import.meta.env.VITE_BACKEND_URL?.trim();
export const BACKEND_URL = configuredBackend
  ? stripTrailingSlash(configuredBackend)
  : import.meta.env.PROD ? null : 'http://localhost:8000';

// Optional external events feed. When unset, the map shows no events.
export const EVENTS_API_URL = import.meta.env.VITE_EVENTS_API_URL?.trim() || '';
// Explicit demo mode: show labelled, invented sample events instead of a feed.
export const EVENTS_DEMO_MODE = import.meta.env.VITE_EVENTS_DEMO === 'true';

// Browser basemap config. Provider overrides must include their required attribution.
const providerUrl = import.meta.env.VITE_MAP_TILE_URL?.trim();
const providerAttribution = import.meta.env.VITE_MAP_TILE_ATTRIBUTION?.trim();
const boundariesOnly = import.meta.env.VITE_MAP_BASEMAP === 'boundaries';

export const MAP_TILE_CONFIG_INCOMPLETE = !boundariesOnly
  && Boolean(providerUrl) !== Boolean(providerAttribution);
export const MAP_BASEMAP_ENABLED = !boundariesOnly && !MAP_TILE_CONFIG_INCOMPLETE;
export const MAP_TILE_URL = boundariesOnly || MAP_TILE_CONFIG_INCOMPLETE
  ? null
  : providerUrl || null;
export const MAP_TILE_SUBDOMAINS = MAP_TILE_URL?.includes('{s}')
  ? tileSubdomains(import.meta.env.VITE_MAP_TILE_SUBDOMAINS)
  : undefined;
export const MAP_TILE_ATTRIBUTION = providerAttribution;
