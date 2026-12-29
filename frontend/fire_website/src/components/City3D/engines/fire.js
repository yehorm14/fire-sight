/** A fire in the address: ?fire=lat,lon. */
export const formatFire = ([lon, lat]) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

export function parseFire(text) {
  const parts = String(text ?? '').split(',');
  if (parts.length !== 2 || parts.some((part) => part.trim() === '')) return null;
  const [lat, lon] = parts.map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lon, lat] : null;
}
