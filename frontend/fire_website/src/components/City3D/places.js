// The footprint bounds in buildings-index.json, so the whole city fits any screen.
export const WHOLE_CITY = { bounds: [[-4.39242, 55.78127], [-4.07171, 55.92964]], pitch: 0, bearing: 0 };

// A still camera over the centre: a flight across the whole city downloads more than the 3 MB budget.
export const OPENING_CAMERA = { center: [-4.2508, 55.8606], zoom: 15, pitch: 60, bearing: -24 };

export const PLACES = [
  { name: 'George Square', camera: { center: [-4.2508, 55.8606], zoom: 16, pitch: 62, bearing: -24 } },
  { name: 'Hope Street', camera: { center: [-4.2578, 55.8622], zoom: 16.4, pitch: 66, bearing: 8 } },
  { name: 'Merchant City', camera: { center: [-4.2455, 55.8583], zoom: 16.4, pitch: 60, bearing: 40 } },
  { name: 'The Clyde', camera: { center: [-4.2585, 55.8562], zoom: 15.9, pitch: 68, bearing: -62 } },
  // The highest ground in the city, seen from the north over Castlemilk.
  { name: 'Cathkin Braes', camera: { center: [-4.2245, 55.8035], zoom: 13.4, pitch: 66, bearing: 186 } },
  { name: 'Whole city', camera: WHOLE_CITY },
];

/** A ward framed whole at a tilt, north up. A tilted view shows less at its near corners, hence zoomOut. */
export function wardView({ geometry }) {
  const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
  const points = rings.flat();
  const lons = points.map(([lon]) => lon);
  const lats = points.map(([, lat]) => lat);
  return {
    bounds: [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
    pitch: 45,
    bearing: 0,
    zoomOut: 0.2,
  };
}
