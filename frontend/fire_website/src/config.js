// Single place for runtime configuration. Set these in .env.local (see ../.env.example).
const configuredBackend = import.meta.env.VITE_BACKEND_URL?.trim();
export const BACKEND_URL = configuredBackend
  ? configuredBackend.replace(/\/+$/, '')
  : import.meta.env.PROD ? null : 'http://localhost:8000';

// Streets and names come from OpenFreeMap, unless this deployment asks for ward boundaries only.
export const MAP_BASEMAP_ENABLED = import.meta.env.VITE_MAP_BASEMAP !== 'boundaries';
