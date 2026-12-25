import { startTimeLimit } from '../../../startTimeLimit';
import { readJsonWithin } from '../../../useApiResource';

const API = 'https://api.glasgow.gov.uk/traffic/v1/movement/';
// The current readings are about 1 MB and have taken 6 seconds to arrive.
const TIMEOUT_MS = 20_000;
// Far above what the feed sends (1,000 readings, about 1,300 sites).
const MOST_ROWS = 10_000;
// The readings are about 1 MB. Past this the body is dropped unread, so that a feed we do not
// control cannot fill the phone's memory.
const MOST_BYTES = 4_000_000;
// No count of vehicles past one detector comes near this. A larger number is a fault in the feed.
const MOST_FLOW = 100_000;
// A time further ahead of the device's clock than this has no age that can be stated.
const MOST_AHEAD_MS = 5 * 60_000;
// Where a detector can be drawn: the limits of the 3D map.
const WEST = -4.75;
const EAST = -3.75;
const SOUTH = 55.68;
const NORTH = 56.02;

export const NO_TRAFFIC = { type: 'FeatureCollection', features: [] };

async function getJson(path, signal) {
  const response = await fetch(API + path, { signal, credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error('The council traffic feed did not answer.');
  const body = await readJsonWithin(response, MOST_BYTES);
  if (!Array.isArray(body) || body.length > MOST_ROWS) throw new Error('The council traffic feed sent something unexpected.');
  return body;
}

// The feed is untrusted: its text is shortened and stripped of control and direction characters.
const text = (value) => (typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  : '');
const siteKey = (value) => text(value).toUpperCase();
const degrees = (value) => (typeof value === 'string' && value.trim() ? Number(value) : NaN);
// Times carry no zone. The batch ids beside them end in Z, so they are read as UTC.
export const parseTime = (time) => (typeof time === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/.test(time)
  ? Date.parse(time.endsWith('Z') ? time : `${time}Z`)
  : NaN);

/**
 * Joins current readings to detector positions. A reading without a usable value, time or position
 * is left out; `total` keeps the number of readings, less superseded duplicates, so that the page can say how many.
 */
export function joinTraffic(sites, readings) {
  const positions = new Map(sites.map((site) => [siteKey(site?.siteId), site?.from]));
  const features = new Map();
  let superseded = 0;
  for (const reading of readings) {
    const id = siteKey(reading?.groupKey);
    const from = positions.get(id);
    const flow = reading?.measurements?.flow?.[0]?.value;
    const lon = degrees(from?.long);
    const lat = degrees(from?.lat);
    if (!id || !(lon >= WEST && lon <= EAST && lat >= SOUTH && lat <= NORTH)) continue;
    if (!Number.isFinite(flow) || flow < 0 || flow > MOST_FLOW || !Number.isFinite(parseTime(reading.time))) continue;
    // Of two usable readings of one detector, one is superseded, whichever came first.
    if (features.has(id)) superseded += 1;
    if (features.get(id)?.properties.time >= reading.time) continue;
    features.set(id, {
      type: 'Feature',
      properties: { id, name: text(from.description) || id, flow, time: reading.time },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    });
  }
  return { type: 'FeatureCollection', features: [...features.values()], total: readings.length - superseded };
}

/** The oldest and newest reading times. */
export function timeRange({ features }) {
  const times = features.map(({ properties }) => properties.time).sort();
  return [times[0] ?? '', times.at(-1) ?? ''];
}

export const clock = (time) => time.replace('T', ' ').slice(0, 16);

/** How old a reading is, or null when its time is ahead of the clock. */
export function age(time, now) {
  const elapsed = now - parseTime(time);
  if (elapsed < -MOST_AHEAD_MS) return null;
  const minutes = Math.max(0, Math.round(elapsed / 60_000));
  if (minutes < 1) return 'under a minute';
  if (minutes < 120) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  if (minutes < 2880) return `${Math.round(minutes / 60)} hours`;
  return `${Math.round(minutes / 1440)} days`;
}

export async function loadTraffic(signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const stopTimeLimit = startTimeLimit(TIMEOUT_MS, abort);
  try {
    const [sites, readings] = await Promise.all([getJson('sites', controller.signal), getJson('now', controller.signal)]);
    const traffic = joinTraffic(sites, readings);
    if (!traffic.features.length) throw new Error('The council traffic feed has no current readings.');
    return traffic;
  } finally {
    stopTimeLimit();
    signal?.removeEventListener('abort', abort);
    // Stops the other request when one has failed.
    controller.abort();
  }
}
