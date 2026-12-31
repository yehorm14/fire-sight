import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { boxesMeet } from '../uk/ukRisk';
import { useFilesByCode } from '../uk/useUkFiles';
import { WALKERS_CLOSER, showsFrom } from './place';
import { createFleet, crowdOfAll } from './tracks';

const FAILED = { cars: 'The moving traffic could not load.', people: 'The moving people could not load.' };
const EXTERNAL = { external: true };
/** Glasgow has a file of its own, with the height of its streets. */
const GLASGOW = { code: 'glasgow', box: [-4.41, 55.77, -4.05, 55.94] };
const ROOT = '/data/moving';
/** The files for a wide screen at the furthest zoom that shows traffic, and how many stay in memory after a journey. */
const [MOST_AT_ONCE, MOST_KEPT] = [14, 24];

/** How long a file that cannot be reached is asked for again before the failure is shown. */
const KEEP_TRYING_MS = 12_000;
const TRY_AGAIN_MS = 1000;

async function ask(path, signal) {
  for (const until = Date.now() + KEEP_TRYING_MS; ;) {
    try {
      return await fetch(path, { signal });
    } catch (error) {
      if (signal.aborted || Date.now() > until) throw error;
      await new Promise((again) => { setTimeout(again, TRY_AGAIN_MS); });
    }
  }
}

const reader = (kind, glasgow) => async (code, signal) => {
  const path = code === GLASGOW.code ? glasgow : `${ROOT}/${kind}/${code}.json`;
  const response = await ask(path, signal);
  if (!response.ok) throw new Error(`${path} could not load.`);
  return createFleet(kind, await response.json());
};
const READ = { cars: reader('cars', '/data/city3d/traffic.json'), people: reader('people', '/data/city3d/people.json') };

/** The codes of the files of `index` in `box`, the nearest to its middle first. */
export function filesIn(index, box, most = MOST_AT_ONCE) {
  const middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const away = ([west, south, east, north]) => Math.hypot(...[[west, east], [south, north]].map(([from, to], i) => Math.max(from - middle[i], 0, middle[i] - to)));
  return index.map(([zoom, x, y, ...own]) => ({ code: `${zoom}-${x}-${y}`, box: own }))
    .filter((file) => boxesMeet(file.box, box))
    .sort((a, b) => away(a.box) - away(b.box))
    .slice(0, most)
    .map(({ code }) => code);
}

const together = (fleets) => ({ fleets, crowd: fleets?.length ? crowdOfAll(fleets) : null });

/** All of `kind` in `box`, from one file or several, as they arrive. The files outside Glasgow are asked for once `near`. */
function useFleets(kind, on, { box, near }) {
  const file = useApiResource(on ? `${ROOT}/index.json` : null, FAILED[kind], EXTERNAL);
  const index = Array.isArray(file.data?.[kind]) ? file.data[kind] : null;
  const wanted = useMemo(() => {
    if (!on) return [];
    return [...(boxesMeet(GLASGOW.box, box) ? [GLASGOW.code] : []), ...(near && index ? filesIn(index, box) : [])];
  }, [on, near, index, box]);
  const { files, failed, retry } = useFilesByCode(on ? ROOT : null, wanted, READ[kind], MOST_KEPT);
  const list = wanted.filter((code) => files.has(code)).sort().join();
  const found = useMemo(() => together(on ? list.split(',').filter(Boolean).map((code) => files.get(code)) : null), [on, list, files]);
  const lost = file.status === 'error' || (file.status === 'ready' && !index);
  const waiting = file.status === 'loading' || wanted.some((code) => !files.has(code));
  return {
    on,
    ...found,
    status: !on ? 'idle' : lost || failed ? 'error' : waiting ? 'loading' : 'ready',
    error: FAILED[kind],
    retry: () => {
      if (lost) file.retry();
      retry();
    },
  };
}

/**
 * The cars (?traffic=1) and the people (?people=1) that move along
 * the streets at the hour of `hours`. Each file is asked for when it is switched on and its place is in view of
 * `region`. `here` says if any of them are, and `far` that the map must come closer to show them.
 */
export function useMoving({ entry, update, hours, region }) {
  const { box, zoom } = region;
  const from = showsFrom(window.innerWidth);
  const cars = useFleets('cars', entry.traffic !== null, { box, near: zoom >= from });
  const people = useFleets('people', entry.people !== null, { box, near: zoom >= from + WALKERS_CLOSER });
  const { hour, day, reducedMotion: still } = hours;
  const mapState = useMemo(
    () => (cars.fleets || people.fleets ? { cars: cars.fleets, people: people.fleets, hour, day, still } : null),
    [cars.fleets, people.fleets, hour, day, still],
  );
  const isHere = ({ fleets }) => Boolean(fleets?.some(({ within }) => boxesMeet(within, box)));
  const [carsHere, peopleHere] = [cars, people].map(isHere);
  return {
    on: cars.on || people.on,
    still,
    far: zoom < from,
    here: carsHere || peopleHere,
    /** Outside Glasgow the walkers come later than the cars. */
    walkersFar: people.on && !boxesMeet(GLASGOW.box, box) && zoom < from + WALKERS_CLOSER,
    /** Both come and go together. A link of before with one of them keeps showing that one. */
    setOn: (on) => update({ traffic: on ? '1' : null, people: on ? '1' : null }),
    cars: { ...cars, here: carsHere },
    people: { ...people, here: peopleHere },
    mapState,
  };
}
