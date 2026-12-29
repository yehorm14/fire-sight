export const BURNT_URL = '/data/burnt-ground/areas.json';
const LISTED = 12;
const WIDEST_ZOOM = 9;
const CLOSEST_ZOOM = 14;

/** Who found it, in words: `by` in the file (data-pipeline/burnt_ground/build.py). */
export const FOUND_BY = {
  effis: 'the European Forest Fire Information System, from satellite pictures, so its edge is rough',
  program: 'NatureScot’s program, in satellite pictures',
  jhi: 'a source that NatureScot lists as JHI',
};

export const monthLabel = (day, month = 'long') => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { month, year: 'numeric', timeZone: 'UTC' });
export const hectaresLabel = (area) => `${area.toLocaleString('en-GB')} hectares`;

/** Only what a person mapped is known to be a wildfire. */
export const burntTitle = ({ by, name }) => [by === 'hand' ? 'Wildfire' : 'Burnt ground', name].filter(Boolean).join(': ');

/** The camera that shows a whole outline: { center, zoom }. */
export function viewOfShape({ type, coordinates }) {
  const points = (type === 'MultiPolygon' ? coordinates.flat() : coordinates).flat();
  const [west, south, east, north] = points.reduce(
    (box, [lon, lat]) => [Math.min(box[0], lon), Math.min(box[1], lat), Math.max(box[2], lon), Math.max(box[3], lat)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const zoom = Math.log2(200 / Math.max(east - west, 2 * (north - south)));
  return { center: [(west + east) / 2, (south + north) / 2], zoom: Math.min(CLOSEST_ZOOM, Math.max(WIDEST_ZOOM, zoom)) };
}

/** The largest wildfires that have a name. The file has the largest first, and some names several times for one month. */
export function largestFires({ features }, count = LISTED) {
  const seen = new Set();
  const found = [];
  for (const { id, properties, geometry } of features) {
    const key = `${properties.name} ${properties.date.slice(0, 7)}`;
    if (properties.by === 'hand' && properties.name && !seen.has(key)) {
      seen.add(key);
      found.push({ ...properties, id, view: viewOfShape(geometry) });
      if (found.length === count) break;
    }
  }
  return found;
}
