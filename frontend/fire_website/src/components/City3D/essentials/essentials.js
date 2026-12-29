import { nearestSites } from '../sites/sites';

/** Care homes, schools, ambulance stations, fuel stations and battery sites (docs/PLACES.md). Nothing here knows the map. */
export const KINDS = [
  { id: 'care', label: 'Care home', many: 'Care homes' },
  { id: 'school', label: 'School', many: 'Schools' },
  { id: 'ambulance', label: 'Ambulance station', many: 'Ambulance stations' },
  { id: 'fuel', label: 'Fuel station', many: 'Fuel stations' },
  { id: 'battery', label: 'Battery storage site', many: 'Battery storage sites' },
];
/** What follows [kind, lon, lat, name] in a row of a file. */
const DETAILS = { care: ['beds', 'homes'], school: ['type', 'roll'], fuel: ['brand', 'motorway'], battery: ['runs', 'mw'] };
/** The files around the middle of the map reach this far at least, everywhere in the UK, so nothing nearer is missed. */
export const REACH_M = 15_000;

/** The map tile a place is in and the eight around it, as "x-y". */
export function cellsAround([lon, lat], zoom) {
  const size = 2 ** zoom;
  const angle = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * size);
  const y = Math.floor(((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * size);
  return [-1, 0, 1].flatMap((across) => [-1, 0, 1].map((down) => `${x + across}-${y + down}`));
}

/** The rows of some files as shapes for the map. `kinds` is the order of index.json. */
export const shapesOf = (rows, kinds) => ({
  type: 'FeatureCollection',
  features: rows.map(([index, lon, lat, name, ...values]) => {
    const kind = kinds[index];
    const details = (DETAILS[kind] ?? []).map((key, at) => [key, values[at]]).filter(([, value]) => value !== undefined && value !== null);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { kind, name, ...Object.fromEntries(details) } };
  }),
});

export const nearestOf = (data, kind, centre, most) => nearestSites(data, kind, centre, most).filter(({ metres }) => metres <= REACH_M);

/** One line on what a place is. */
export function describe({ kind, name, beds, homes, type, roll, brand, motorway, runs, mw }) {
  if (homes) return `${homes} care homes at one postcode, ${beds.toLocaleString('en-GB')} beds in all`;
  if (kind === 'care') return `Care home${beds ? `, ${beds} ${beds === 1 ? 'bed' : 'beds'}` : ''}`;
  if (kind === 'school') return `${type ? `${type} school` : 'School'}${roll ? `, ${roll.toLocaleString('en-GB')} pupils` : ''}`;
  if (kind === 'fuel') return `${motorway ? 'Fuel station on a motorway' : 'Fuel station'}${brand && brand !== name ? `, ${brand}` : ''}`;
  if (kind === 'battery') return `Battery storage site${mw ? `, ${mw.toLocaleString('en-GB')} MW` : ''}${runs ? '' : ', being built'}`;
  return KINDS.find(({ id }) => id === kind)?.label ?? '';
}
