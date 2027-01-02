import { LETTERS } from '../arrivals/arrivals';
import { landingOf } from '../places';
import { nationName, viewOf } from '../uk/ukRisk';
import { plain } from './plain';

const KINDS = ['city', 'council', 'town', 'ward'];
/** Places come in thousandths of a degree. */
const STEPS = 1000;
/** No hamlet is shown closer than this, in degrees: about two kilometres across. */
const LEAST = { wide: 0.03, high: 0.015 };

/** A name as `findPlaces` searches it. */
const searched = (name, other) => ({ name: other ? `${name} (${other})` : name, names: [name, other].filter(Boolean).map(plain) });

/** A box of at least LEAST around the same middle, [west, south, east, north]. */
function roomy([west, south, wide, high]) {
  const [x, y] = [Math.max(0, LEAST.wide - wide) / 2, Math.max(0, LEAST.high - high) / 2];
  return [west - x, south - y, west + wide + x, south + high + y];
}

/** The towns and wards of `find/places.json` (docs/FIND.md): [{ kind, name, names, council, box }]. */
export function readPlaces({ councils, towns, wards }) {
  const listed = (kind, { name, other, council, west, south, wide, high }) => name.map((it, at) => ({
    kind, ...searched(it, other[at]), council: councils[council[at]], box: [west, south, wide, high].map((column) => column[at] / STEPS),
  }));
  return [...listed('town', towns), ...listed('ward', wards)];
}

const inside = ([x, y], [west, south, wide, high]) => x >= west && x <= west + wide && y >= south && y <= south + high;

/** What is listed of the towns and wards that match: with its council, and a camera that frames it. */
function shownPlace({ kind, name, council, box }, councils) {
  const within = councils?.get(council)?.name;
  const note = within ? { town: `in ${within}`, ward: `ward of ${within}` }[kind] : { town: 'town or village', ward: 'ward' }[kind];
  return { kind, name, note, place: { name, camera: viewOf(roomy(box)) } };
}

/** How well a place answers what was typed, the best first, or -1. */
function rankOf(names, wanted) {
  const ranks = names.map((name) => [name === wanted, name.startsWith(wanted), name.includes(` ${wanted}`), name.includes(wanted)].indexOf(true)).filter((rank) => rank >= 0);
  return ranks.length ? Math.min(...ranks) : -1;
}

/**
 * The cities, councils, towns and wards whose name holds what was typed, those that are or begin with it first: [{ kind, name, note, ... }].
 * `cities` are places of places.js, `councils` the map of useUk, `wards` Glasgow's [{ id, name }] and `places` of readPlaces; all but the
 * first may still be on their way. A city stands for the council and the town of the same name, and a council for the town, since the map
 * describes the council it is over.
 */
export function findPlaces(typed, { cities, councils, wards, places }, most = 7) {
  const wanted = plain(typed);
  if (wanted.length < LETTERS) return [];
  const taken = new Set(cities.map(({ name }) => plain(name)));
  const isListed = ({ kind, names: [name], council, box }) => kind === 'town' && (plain(councils?.get(council)?.name ?? '') === name
    || cities.some((city) => plain(city.name) === name && inside(landingOf(city.camera).center, box)));
  const all = [
    ...cities.map((place) => ({ names: [plain(place.name)], found: { kind: 'city', name: place.name, place, note: 'city' } })),
    ...[...(councils?.values() ?? [])].filter(({ name }) => !taken.has(plain(name)))
      .map(({ code, name, other, nation }) => ({ names: [name, other].filter(Boolean).map(plain), found: { kind: 'council', name, code, note: `council area, ${nationName(nation)}` } })),
    ...(wards ?? []).map(({ id, name }) => ({ names: [plain(name)], found: { kind: 'ward', name, id, note: 'ward of Glasgow' } })),
    ...(places ?? []).map((found) => ({ names: found.names, found })),
  ];
  return all.map((one, at) => ({ ...one, at, rank: rankOf(one.names, wanted) }))
    .filter(({ rank, found }) => rank >= 0 && !(found.box && isListed(found)))
    /** Towns come in the order of their size, which is worth more than the alphabet. */
    .sort((a, b) => a.rank - b.rank || KINDS.indexOf(a.found.kind) - KINDS.indexOf(b.found.kind)
      || (a.found.kind === 'town' ? a.at - b.at : a.found.name.localeCompare(b.found.name)))
    .slice(0, most)
    .map(({ found }) => (found.box ? shownPlace(found, councils) : found));
}
