import { metresBetween } from '../shape';

/** The signs of sites.geojson: fire stations, emergency hospitals and large power stations. Nothing here knows the map. */
export const KINDS = [
  { id: 'fire', label: 'Fire station', many: 'Fire stations' },
  { id: 'hospital', label: 'Hospital with emergency care', many: 'Emergency hospitals' },
  { id: 'power', label: 'Power station', many: 'Large power stations' },
];
export const kindLabel = (id) => KINDS.find((kind) => kind.id === id)?.label ?? '';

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
