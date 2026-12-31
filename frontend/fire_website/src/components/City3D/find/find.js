import { LETTERS } from '../arrivals/arrivals';
import { nationName } from '../uk/ukRisk';

const KINDS = ['city', 'council', 'ward'];

/**
 * The cities, councils and wards of Glasgow whose name holds what was typed, those that begin with it first: [{ kind, name, note, ... }].
 * `cities` are places of places.js, `councils` the map of useUk and `wards` [{ id, name }]; the last two may still be on their way.
 * A city stands for the council of the same name, since the map describes the council it is over.
 */
export function findPlaces(typed, { cities, councils, wards }, most = 6) {
  const wanted = typed.trim().toLowerCase();
  if (wanted.length < LETTERS) return [];
  const taken = new Set(cities.map(({ name }) => name.toLowerCase()));
  const all = [
    ...cities.map((place) => ({ kind: 'city', name: place.name, place, note: 'city' })),
    ...[...(councils?.values() ?? [])].filter(({ name }) => !taken.has(name.toLowerCase()))
      .map(({ code, name, nation }) => ({ kind: 'council', name, code, note: `council area, ${nationName(nation)}` })),
    ...(wards ?? []).map(({ id, name }) => ({ kind: 'ward', name, id, note: 'ward of Glasgow' })),
  ];
  const rank = ({ name }) => (name.toLowerCase().startsWith(wanted) ? 0 : 1);
  return all.filter(({ name }) => name.toLowerCase().includes(wanted))
    .sort((a, b) => rank(a) - rank(b) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name))
    .slice(0, most);
}

/** Whether what was typed is a postcode or the start of one, which no file here can place yet. */
export const looksLikePostcode = (typed) => /^[a-z]{1,2}\d[a-z\d]?(\s*\d[a-z]{0,2})?$/i.test(typed.trim());
