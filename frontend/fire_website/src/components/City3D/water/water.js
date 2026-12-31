import { metresBetween } from '../shape';

/** Words and distances for open water and hydrants. Nothing here knows the map. */
const WATER_REACH_M = 25_000;
const HYDRANT_REACH_M = 2_000;

const number = (value) => value.toLocaleString('en-GB');

/** The same words as the labels on the map (waterLayer.js), which MapLibre puts together. */
export function volumeLabel({ volume, how }) {
  const size = volume >= 1e6 ? `${number(Math.round(volume / 1e5) / 10)} million m³` : `${number(volume)} m³`;
  return how === 'estimate' ? `about ${size}` : size;
}

export const areaLabel = (area) => (area >= 1e6 ? `${number(Math.round(area / 1e5) / 10)} km²` : `${number(Math.round(area / 1e3) / 10)} hectares`);

export const waterName = ({ name }) => name || 'Unnamed water';

const sizeOf = (water) => (water.volume ? volumeLabel(water) : areaLabel(water.area));

/** The places where a road reaches water, as { at, metres, water, isPublic }, nearest first. */
function placesFrom(access, centre) {
  return (access?.places ?? []).map(([lon, lat, index, isPublic]) => ({
    at: [lon, lat], metres: metresBetween(centre, [lon, lat]), water: access.waters[index], isPublic: isPublic === 1,
  })).sort((a, b) => a.metres - b.metres);
}

/** The `most` nearest waters that a road reaches, each at its nearest such place. */
export function nearestWaters(access, centre, most) {
  const seen = new Set();
  return placesFrom(access, centre)
    .filter(({ metres, water }) => metres <= WATER_REACH_M && !seen.has(water.id) && seen.add(water.id))
    .slice(0, most)
    .map(({ water, ...place }) => ({ ...place, kind: 'water', properties: water, name: `${waterName(water)}, ${sizeOf(water)}` }));
}

/** Where a road reaches one water, nearest to `centre` first. */
export function reachesOf(access, id, centre, most) {
  return placesFrom(access, centre).filter(({ water }) => water.id === id).slice(0, most)
    .map(({ water, isPublic, ...place }, at) => ({
      ...place, isPublic, kind: 'water', properties: water, name: `Place ${at + 1}, ${isPublic ? 'public road' : 'track or private road'}`,
    }));
}

export function nearestHydrants(data, centre, most) {
  return (data?.features ?? [])
    .map(({ properties, geometry: { coordinates } }) => ({ kind: 'hydrant', properties, at: coordinates, metres: metresBetween(centre, coordinates) }))
    .filter(({ metres }) => metres <= HYDRANT_REACH_M)
    .sort((a, b) => a.metres - b.metres).slice(0, most)
    .map((hydrant, at) => ({ ...hydrant, name: `Hydrant ${at + 1}` }));
}

/** The places as shapes for the map. */
export const reachShapes = (access) => ({
  type: 'FeatureCollection',
  features: access.places.map(([lon, lat, , isPublic]) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { public: isPublic === 1 },
  })),
});

/** The places of several files as one, each still leading to its own water. */
export function joinAccess(files) {
  const waters = files.flatMap((file) => file.waters);
  let before = 0;
  const places = files.flatMap((file) => {
    const start = before;
    before += file.waters.length;
    return file.places.map(([lon, lat, index, isPublic]) => [lon, lat, start + index, isPublic]);
  });
  return { waters, places };
}

/** The hydrants of several files as shapes. What nobody noted is an empty text in the files, and left out here. */
export const hydrantShapes = (files) => ({
  type: 'FeatureCollection',
  features: files.flat().map(([lon, lat, type, surveyed, edited]) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: Object.fromEntries(Object.entries({ type, surveyed, edited }).filter(([, value]) => value)),
  })),
});
