import { areaM2, boxOf, flatAround, holds, metresBetween, polygonsOf } from '../shape';

/** Further than this a street is not where one would look for the door. */
const STREET_M = 60;
const STREET_TILE_ZOOM = 14;
const NO_STREET = ['rail', 'transit', 'ferry', 'aerialway'];

/** The kinds that say who is in a building, and when, for OpenMapTiles' `class` of a place. */
const USES = {
  restaurant: 'food', fast_food: 'food', cafe: 'food', ice_cream: 'food', bar: 'pub', beer: 'pub',
  lodging: 'sleep', hospital: 'health', doctors: 'health', dentist: 'health', pharmacy: 'health',
  school: 'school', college: 'school', kindergarten: 'school', place_of_worship: 'worship',
  theatre: 'venue', cinema: 'venue', museum: 'venue', library: 'venue', art_gallery: 'venue', sports_centre: 'venue', town_hall: 'venue',
  shop: 'shop', grocery: 'shop', clothing_store: 'shop', alcohol_shop: 'shop', bakery: 'shop', butcher: 'shop', hairdresser: 'shop',
  laundry: 'shop', music: 'shop', post: 'shop', office: 'office', bank: 'office', fuel: 'fuel',
};

/** Street tiles cut what crosses their edge, so only an outline inside one tile is sure to be whole. */
function isWhole([west, south, east, north]) {
  const tiles = 2 ** STREET_TILE_ZOOM;
  const column = (lon) => Math.floor(((lon + 180) / 360) * tiles);
  const row = (lat) => Math.floor((0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * tiles);
  return column(west) === column(east) && row(south) === row(north);
}

/** The lines of a street, and none of a junction, which is a point. */
const linesOf = ({ type, coordinates }) => ({ LineString: [coordinates], MultiLineString: coordinates })[type] ?? [];

/** Metres from a place to the nearest point of a line. */
function metresToLine(place, line) {
  const flat = line.map(flatAround(place).to);
  let nearest = Infinity;
  for (let i = 1; i < flat.length; i += 1) {
    const [[ax, ay], [bx, by]] = [flat[i - 1], flat[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const share = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(ax + share * dx, ay + share * dy));
  }
  return nearest;
}

/** The named street nearest to a building's walls, or null. */
export function nearestStreet(streets, geometry) {
  const walls = polygonsOf(geometry).flatMap(([outer]) => outer);
  let [best, name] = [STREET_M, null];
  for (const { properties, geometry: line } of streets) {
    if (!properties.name || NO_STREET.includes(properties.class)) continue;
    for (const points of linesOf(line)) {
      const metres = Math.min(...walls.map((corner) => metresToLine(corner, points)));
      if (metres < best) [best, name] = [metres, properties.name];
    }
  }
  return name;
}

/** How many places of each kind lie inside the outline: { food: 2, shop: 1 }. A place on two tiles counts once. */
export function usesInside(places, geometry) {
  const seen = new Set();
  const uses = {};
  for (const { properties, geometry: { coordinates } } of places) {
    const use = USES[properties.class];
    const id = `${properties.name}|${properties.class}`;
    if (!use || seen.has(id) || !holds(geometry, coordinates)) continue;
    seen.add(id);
    uses[use] = (uses[use] ?? 0) + 1;
  }
  return uses;
}

/** Streets that pass near: a street is long, so one of its corners can be far from the building. */
const near = (at, metres) => ({ geometry }) => {
  const lines = linesOf(geometry);
  if (!lines.length) return false;
  const box = boxOf({ type: 'Polygon', coordinates: lines });
  const closest = [Math.min(box[2], Math.max(box[0], at[0])), Math.min(box[3], Math.max(box[1], at[1]))];
  return metresBetween(at, closest) < metres;
};

/**
 * What the map's own tiles say about a building: { geometry, at, box, area, street, uses, streets }. `area` is null where a tile may
 * have cut the outline, and `streets` is false without the street map, when nothing is known about the last two.
 */
export function lookAt(map, geometry, { whole }) {
  const box = boxOf(geometry);
  const at = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const streets = Boolean(map.getSource('openmaptiles'));
  const read = (sourceLayer) => (streets ? map.querySourceFeatures('openmaptiles', { sourceLayer }) : []);
  const reach = metresBetween([box[0], box[1]], [box[2], box[3]]) / 2 + STREET_M;
  return {
    geometry, at, box, streets,
    area: whole || isWhole(box) ? Math.round(areaM2(geometry)) : null,
    street: nearestStreet(read('transportation_name').filter(near(at, reach)), geometry),
    uses: usesInside(read('poi'), geometry),
  };
}
