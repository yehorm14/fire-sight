import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { boxesMeet } from '../uk/ukRisk';
import { useFilesByCode } from '../uk/useUkFiles';
import { showsFrom } from './place';
import { createFleet, crowdOfAll } from './tracks';

const FAILED = { cars: 'The moving traffic could not load.', people: 'The moving people could not load.' };
const EXTERNAL = { external: true };
/** Glasgow has a file of its own, with the height of its streets. */
const GLASGOW = { code: 'glasgow', box: [-4.41, 55.77, -4.05, 55.94] };
const PEOPLE = '/data/city3d/people.json';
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

async function readCars(code, signal) {
  const path = code === GLASGOW.code ? '/data/city3d/traffic.json' : `${ROOT}/cars/${code}.json`;
  const response = await ask(path, signal);
  if (!response.ok) throw new Error(`${path} could not load.`);
  return createFleet('cars', await response.json());
}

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

/** The cars in `view`, from one file or several, as they arrive. */
function useCars(on, { box, near }) {
  const file = useApiResource(on ? `${ROOT}/index.json` : null, FAILED.cars, EXTERNAL);
  const index = Array.isArray(file.data?.cars) ? file.data.cars : null;
  const wanted = useMemo(() => {
    if (!on) return [];
    return [...(boxesMeet(GLASGOW.box, box) ? [GLASGOW.code] : []), ...(near && index ? filesIn(index, box) : [])];
  }, [on, near, index, box]);
  const { files, failed, retry } = useFilesByCode(on ? ROOT : null, wanted, readCars, MOST_KEPT);
  const list = wanted.filter((code) => files.has(code)).sort().join();
  const cars = useMemo(() => together(on ? list.split(',').filter(Boolean).map((code) => files.get(code)) : null), [on, list, files]);
  const lost = file.status === 'error' || (file.status === 'ready' && !index);
  const waiting = file.status === 'loading' || wanted.some((code) => !files.has(code));
  return {
    on,
    ...cars,
    status: !on ? 'idle' : lost || failed ? 'error' : waiting ? 'loading' : 'ready',
    error: FAILED.cars,
    retry: () => {
      if (lost) file.retry();
      retry();
    },
  };
}

function usePeople(on) {
  const file = useApiResource(on ? PEOPLE : null, FAILED.people, { external: true, wakeWindowMs: KEEP_TRYING_MS });
  const fleet = useMemo(() => {
    try {
      return file.data && createFleet('people', file.data);
    } catch (error) {
      console.warn(error);
      return null;
    }
  }, [file.data]);
  const people = useMemo(() => together(on && fleet ? [fleet] : null), [on, fleet]);
  return { on, ...people, status: file.status === 'ready' && !fleet ? 'error' : file.status, error: FAILED.people, retry: file.retry };
}

/**
 * The cars (?traffic=1, or ?traffic=live with the council's readings too) and the people (?people=1) that move along
 * the streets at the hour of `hours`. Each file is asked for when it is switched on and its place is in view of
 * `region`. `here` says if any of them are, and `far` that the map must come closer to show them.
 */
export function useMoving({ entry, update, hours, region }) {
  const { box, zoom } = region;
  const near = zoom >= showsFrom(window.innerWidth);
  const view = useMemo(() => ({ box, near }), [box, near]);
  const cars = useCars(entry.traffic !== null, view);
  const people = usePeople(entry.people !== null);
  const { hour, day, reducedMotion: still } = hours;
  const mapState = useMemo(
    () => (cars.fleets || people.fleets ? { cars: cars.fleets, people: people.fleets, hour, day, still } : null),
    [cars.fleets, people.fleets, hour, day, still],
  );
  return {
    on: cars.on || people.on,
    still,
    far: !near,
    here: [cars, people].some(({ fleets }) => fleets?.some(({ within }) => boxesMeet(within, box))),
    cars: { ...cars, setOn: (on) => update({ traffic: on ? '1' : null }) },
    people: { ...people, setOn: (on) => update({ people: on ? '1' : null }) },
    mapState,
  };
}
