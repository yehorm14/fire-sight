// The footprint bounds in buildings-index.json, so the whole city fits any screen.
export const WHOLE_CITY = { bounds: [[-4.39242, 55.78127], [-4.07171, 55.92964]], pitch: 0, bearing: 0 };

// The map opens on all of Glasgow, flat, and leans back as the reader zooms in (tilt.js).
export const OPENING_CAMERA = WHOLE_CITY;

// Three ways back to something known. The ward menu shows any of the 23 wards.
export const PLACES = [
  { name: 'Whole city', camera: WHOLE_CITY },
  { name: 'City centre', camera: { center: [-4.2508, 55.8606], zoom: 16, pitch: 60, bearing: -24 } },
  { name: 'The Clyde', camera: { center: [-4.2585, 55.8562], zoom: 15.9, pitch: 68, bearing: -62 } },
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
