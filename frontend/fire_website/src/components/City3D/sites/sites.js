/** The signs of sites.geojson: fire stations, emergency hospitals and large power stations. Nothing here knows the map. */
export const KINDS = [
  { id: 'fire', label: 'Fire station', many: 'Fire stations' },
  { id: 'hospital', label: 'Hospital with emergency care', many: 'Emergency hospitals' },
  { id: 'power', label: 'Power station', many: 'Large power stations' },
];
export const kindLabel = (id) => KINDS.find((kind) => kind.id === id)?.label ?? '';

const EARTH_M = 6_371_000;
const radians = (degrees) => (degrees * Math.PI) / 180;

/** Metres between two [lon, lat] places, as the crow flies. */
export function metresBetween([lon1, lat1], [lon2, lat2]) {
  const [across, up] = [radians(lon2 - lon1) / 2, radians(lat2 - lat1) / 2];
  const part = Math.sin(up) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(across) ** 2;
  return 2 * EARTH_M * Math.asin(Math.sqrt(part));
}

/** The `most` nearest signs of a kind, as { name, at, metres }, nearest first. */
export function nearestSites(data, kind, place, most = 1) {
  return (data?.features ?? []).filter(({ properties }) => properties.kind === kind)
    .map(({ properties, geometry: { coordinates } }) => ({ name: properties.name, at: coordinates, metres: metresBetween(place, coordinates) }))
    .sort((a, b) => a.metres - b.metres).slice(0, most);
}

/** "350 m" or "1.4 km": no finer than an open map can place things. */
export function distanceLabel(metres) {
  if (metres < 950) return `${Math.max(50, Math.round(metres / 50) * 50)} m`;
  return `${metres < 9950 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000)} km`;
}
