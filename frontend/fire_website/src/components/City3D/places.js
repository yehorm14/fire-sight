import { CITIES } from './cities';

// The footprint bounds in buildings-index.json, so the whole city fits any screen.
export const WHOLE_CITY = { bounds: [[-4.39242, 55.78127], [-4.07171, 55.92964]], pitch: 0, bearing: 0 };

/** Shetland to Scilly. */
export const WHOLE_UK = { bounds: [[-8.2, 49.9], [1.8, 60.9]], pitch: 0, bearing: 0 };

/** What only Glasgow has. A link with one of them and no place was made over Glasgow. */
const OF_GLASGOW = ['ward', 'year', 'flood', 'areas'];

/**
 * Where a link that names no place opens: the whole UK, flat, or all of Glasgow where `entry` of useCityLocation.js
 * carries something of Glasgow's. The map leans back as the reader zooms in (tilt.js).
 */
export const openingCamera = (entry) => (OF_GLASGOW.some((key) => entry[key] !== null) ? WHOLE_CITY : WHOLE_UK);

/** About where a map of a usual size lands for a camera, as { center, zoom, pitch, bearing }. One with bounds is fitted to the screen only by the map. */
export function landingOf({ bounds, center, zoom, pitch = 0, bearing }) {
  if (!bounds) return { center, zoom, pitch, bearing };
  const [[west, south], [east, north]] = bounds;
  return { center: [(west + east) / 2, (south + north) / 2], zoom: Math.log2(360 / (east - west)), pitch, bearing };
}

/** Ways back to something known. The ward menu shows any of the 23 wards. */
export const PLACES = [
  { name: 'UK', camera: WHOLE_UK },
  { name: 'Glasgow', camera: WHOLE_CITY },
  { name: 'City centre', camera: { center: [-4.2508, 55.8606], zoom: 16, pitch: 60, bearing: -24 } },
  { name: 'The Clyde', camera: { center: [-4.2585, 55.8562], zoom: 15.9, pitch: 68, bearing: -62 } },
];

/** Close enough for the traffic of a whole city centre. */
const CITY_ZOOM = 11.8;

/** Away from Glasgow, or from high up: the other larger cities, and none of the places inside Glasgow. */
export const PLACES_ELSEWHERE = [
  ...PLACES.slice(0, 2),
  ...CITIES.filter(({ id }) => id !== 'glasgow').map(({ name, centre }) => ({ name, camera: { center: centre, zoom: CITY_ZOOM, pitch: 0, bearing: 0 } })),
];

/** A ward framed whole, north up. The map tilts by itself for its zoom, and shows less at its near corners: zoomOut. */
export function wardView({ geometry }) {
  const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
  const points = rings.flat();
  const lons = points.map(([lon]) => lon);
  const lats = points.map(([, lat]) => lat);
  return {
    bounds: [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
    bearing: 0,
    zoomOut: 0.2,
  };
}
