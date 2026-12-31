import { CITIES } from './cities';

// The footprint bounds in buildings-index.json, so the whole city fits any screen.
export const WHOLE_CITY = { bounds: [[-4.39242, 55.78127], [-4.07171, 55.92964]], pitch: 0, bearing: 0 };

/** Shetland to Scilly. */
export const WHOLE_UK = { bounds: [[-8.2, 49.9], [1.8, 60.9]], pitch: 0, bearing: 0 };

// The map opens on all of Glasgow, flat, and leans back as the reader zooms in (tilt.js).
export const OPENING_CAMERA = WHOLE_CITY;

/** Ways back to something known. The ward menu shows any of the 23 wards. */
export const PLACES = [
  { name: 'UK', camera: WHOLE_UK },
  { name: 'Glasgow', camera: WHOLE_CITY },
  { name: 'City centre', camera: { center: [-4.2508, 55.8606], zoom: 16, pitch: 60, bearing: -24 } },
  { name: 'The Clyde', camera: { center: [-4.2585, 55.8562], zoom: 15.9, pitch: 68, bearing: -62 } },
];

/** Close enough for the traffic of a whole city centre. */
const CITY_ZOOM = 11.8;

const cameraOf = ({ name, centre }) => ({ name, camera: { center: centre, zoom: CITY_ZOOM, pitch: 0, bearing: 0 } });
const isShown = ({ id }) => ['edinburgh', 'london', 'birmingham', 'manchester', 'leeds', 'liverpool', 'cardiff'].includes(id);

/** Away from Glasgow, or from high up: the best known of the other cities, and none of the places inside Glasgow. */
export const PLACES_ELSEWHERE = [...PLACES.slice(0, 2), ...CITIES.filter(isShown).map(cameraOf)];

/** All other cities, by name. */
export const MORE_CITIES = CITIES.filter((city) => city.id !== 'glasgow' && !isShown(city)).map(cameraOf).sort((a, b) => (a.name < b.name ? -1 : 1));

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
