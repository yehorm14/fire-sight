import { useCallback, useEffect, useRef, useState } from 'react';
import { parseFire } from './engines/fire';
import { isAhead } from './uk/outlook';

// View state in the URL (ADR-008). Only the format is checked here; each consumer
// falls back when it does not know an id. Invalid values are dropped on the next write.
const between = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export function parseCamera(at) {
  const parts = String(at ?? '').split(',');
  if (parts.length !== 5 || parts.some((part) => part.trim() === '')) return null;
  const [lat, lon, zoom, pitch, bearing] = parts.map(Number);
  if (!between(lat, -90, 90) || !between(lon, -180, 180) || !between(zoom, 0, 22)
      || !between(pitch, 0, 85) || !between(bearing, -360, 360)) return null;
  return { center: [lon, lat], zoom, pitch, bearing };
}

export function formatCamera({ center: [lon, lat], zoom, pitch, bearing }) {
  return [lat.toFixed(5), lon.toFixed(5), zoom.toFixed(2), Math.round(pitch), Math.round(bearing)].join(',');
}

const PARAMS = {
  ward: (value) => /^S\d{8}$/.test(value),
  year: (value) => /^\d{4}$/.test(value) && between(Number(value), 2009, 2028),
  flood: (value) => /^[a-z][a-z-]{0,39}$/.test(value),
  zones: (value) => value === '1',
  burnt: (value) => value === '1',
  traffic: (value) => value === '1',
  reach: (value) => /^(now|after)-(first|second)$/.test(value),
  people: (value) => value === '1',
  fire: (value) => parseFire(value) !== null,
  hour: (value) => /^(1?\d|2[0-3])$/.test(value),
  day: (value) => ['weekday', 'weekend'].includes(value),
  signs: (value) => value === '0',
  water: (value) => value === '1',
  essentials: (value) => value === '1',
  place: (value) => /^[ENSW]\d{8}(\.[ENSW]\d{8})?$/.test(value),
  risk: (value) => value === 'buildings',
  areas: (value) => value === '1',
  ahead: isAhead,
  at: (value) => parseCamera(value) !== null,
};

// What links to the pages before ADR-008 also carried. Their ward still opens.
const RETIRED = ['view', 'source', 'fy', 'panel', 'layers', 'pin', 'points', 'warnings'];
const RENAMED = { traffic: { live: '1' } };

export function readCityLocation(search = window.location.search) {
  const query = new URLSearchParams(search);
  return Object.fromEntries(Object.entries(PARAMS).map(([key, valid]) => {
    const written = query.get(key);
    const value = RENAMED[key]?.[written] ?? written;
    return [key, value !== null && valid(value) ? value : null];
  }));
}

function write(entry, method) {
  const url = new URL(window.location.href);
  for (const key of RETIRED) url.searchParams.delete(key);
  for (const key of Object.keys(PARAMS)) {
    if (entry[key] === null) url.searchParams.delete(key);
    else url.searchParams.set(key, entry[key]);
  }
  url.search = url.search.replaceAll('%2C', ',');
  if (url.href === window.location.href) return;
  try {
    window.history[method](window.history.state, '', url);
  } catch {
    // Browsers limit how often history may be written. The view still follows the control.
  }
}

/** `onRestore(restored, left)` hears of each Back or Forward step, after the view state has changed. */
export function useCityLocation(onRestore) {
  const [entry, setEntry] = useState(() => readCityLocation());
  const current = useRef(entry);
  const restoreListener = useRef(onRestore);

  useEffect(() => {
    restoreListener.current = onRestore;
  });

  useEffect(() => {
    function restore() {
      /**
       * Back to another place in the UK shows its own camera. Back to another ward keeps the camera, and the listener frames the ward. An entry
       * with the same ward or without one keeps its own camera, or none if it is the page as it opened: the listener shows it.
       */
      const left = current.current;
      const restored = readCityLocation();
      if (restored.ward && restored.ward !== left.ward && restored.place === left.place) restored.at = left.at ?? restored.at;
      current.current = restored;
      setEntry(restored);
      write(restored, 'replaceState');
      restoreListener.current?.(restored, left);
    }
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const update = useCallback((changes, { push = false } = {}) => {
    const next = { ...current.current, ...changes };
    if (Object.keys(PARAMS).every((key) => next[key] === current.current[key])) return;
    current.current = next;
    write(next, push ? 'pushState' : 'replaceState');
    setEntry(next);
  }, []);

  return { entry, update };
}
