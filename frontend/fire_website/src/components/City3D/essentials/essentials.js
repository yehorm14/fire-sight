import { nearestSites } from '../sites/sites';

/** Care homes, schools, ambulance stations, fuel stations, battery sites and tall flats (docs/PLACES.md). Nothing here knows the map. */
export const KINDS = [
  { id: 'care', label: 'Care home', many: 'Care homes' },
  { id: 'school', label: 'School', many: 'Schools' },
  { id: 'ambulance', label: 'Ambulance station', many: 'Ambulance stations' },
  { id: 'fuel', label: 'Fuel station', many: 'Fuel stations' },
  { id: 'battery', label: 'Battery storage site', many: 'Battery storage sites' },
  { id: 'flats', label: 'Tall block of flats', many: 'Tall blocks of flats' },
];
/** What follows [kind, lon, lat, name] in a row of a file. */
const DETAILS = { care: ['beds', 'homes'], school: ['type', 'roll'], fuel: ['brand', 'motorway'], battery: ['runs', 'mw'], flats: ['floors'] };
/** The files around the middle of the map reach this far at least, everywhere in the UK, so nothing nearer is missed. */
export const REACH_M = 15_000;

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
export function describe({ kind, name, beds, homes, type, roll, brand, motorway, runs, mw, floors }) {
  if (homes) return `${homes} care homes at one postcode, ${beds.toLocaleString('en-GB')} beds in all`;
  if (kind === 'care') return `Care home${beds ? `, ${beds} ${beds === 1 ? 'bed' : 'beds'}` : ''}`;
  if (kind === 'school') return `${type ? `${type} school` : 'School'}${roll ? `, ${roll.toLocaleString('en-GB')} pupils` : ''}`;
  if (kind === 'fuel') return `${motorway ? 'Fuel station on a motorway' : 'Fuel station'}${brand && brand !== name ? `, ${brand}` : ''}`;
  if (kind === 'battery') return `Battery storage site${mw ? `, ${mw.toLocaleString('en-GB')} MW` : ''}${runs ? '' : ', being built'}`;
  if (kind === 'flats') return `Block of flats, ${floors ? `${floors} floors` : '18 m tall or more'}`;
  return KINDS.find(({ id }) => id === kind)?.label ?? '';
}
