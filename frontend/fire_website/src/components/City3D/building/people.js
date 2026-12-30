import { useApiResource } from '../../../useApiResource';
import { boxOf, holds } from '../shape';

const FOLDER = '/data/residents';
const FAILED = 'Some facts about this building could not load.';
const EXTERNAL = { external: true };
/** Files are map tiles of this zoom, and places in them count in steps of a tile's side. As in data-pipeline/residents_ew/build.py. */
const ZOOM = 11;
const STEPS = 8192;
const NUMBERS = 4;

const worldOf = ([lon, lat]) => {
  const angle = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2].map((share) => share * 2 ** ZOOM);
};

/** The file a place is in, and what turns places into steps from the corner of its tile. */
export function peopleCell(place) {
  const corner = worldOf(place).map(Math.floor);
  return { cell: corner.join('-'), to: (at) => worldOf(at).map((value, axis) => (value - corner[axis]) * STEPS) };
}

/**
 * [low, high] for the building with this outline, or null. `file` is x, y, low, high for one building after another, where
 * x and y are a point inside it. An outline that the street map draws as one can hold several.
 */
export function peopleInside(file, geometry, cell) {
  const [column, row] = cell.split('-').map(Number);
  const [west, north, east, south] = (([left, bottom, right, top]) => [[left, top], [right, bottom]])(boxOf(geometry))
    .flatMap((corner) => worldOf(corner).map((value, axis) => (value - [column, row][axis]) * STEPS));
  const placeOf = (x, y) => [
    ((column + x / STEPS) / 2 ** ZOOM) * 360 - 180,
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (row + y / STEPS)) / 2 ** ZOOM))) * 180) / Math.PI,
  ];
  let found = null;
  for (let i = 0; i < file.length; i += NUMBERS) {
    const [x, y, low, high] = file.slice(i, i + NUMBERS);
    if (x < west || x > east || y < north || y > south || !holds(geometry, placeOf(x, y))) continue;
    found = found ? [found[0] + low, found[1] + high] : [low, high];
  }
  return found;
}

const GLASGOW = { url: '/data/city3d/residents.json', census: 2022 };

/**
 * Who may live in a pressed building: { census, people }, or null where no estimate was made or it could not load.
 * `people` is [low, high], null where nothing sure can be said, or undefined while it loads.
 */
export function usePeople(block, look, nation) {
  const covered = !block.uid && look.geometry && ['england', 'wales'].includes(nation);
  const glasgow = useApiResource(block.uid ? GLASGOW.url : null, FAILED, EXTERNAL);
  const index = useApiResource(covered ? `${FOLDER}/index.json` : null, FAILED, EXTERNAL);
  const { cell } = covered ? peopleCell(look.at) : {};
  const has = Boolean(covered && index.data?.cells?.includes(cell));
  const file = useApiResource(has ? `${FOLDER}/cells/${cell}.json` : null, FAILED, EXTERNAL);
  if (block.uid) {
    if (glasgow.status === 'error') return null;
    return { census: GLASGOW.census, people: glasgow.status === 'loading' ? undefined : glasgow.data?.[block.uid] ?? null };
  }
  if (!covered || index.status === 'error' || file.status === 'error') return null;
  if (!index.data || (has && !file.data)) return { census: 2021, people: undefined };
  return { census: 2021, people: has ? peopleInside(file.data, look.geometry, cell) : null };
}
