import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { boxesMeet } from '../uk/ukRisk';
import { createFleet } from './tracks';

const FILES = {
  cars: ['/data/city3d/traffic.json', 'The moving traffic could not load.'],
  people: ['/data/city3d/people.json', 'The moving people could not load.'],
};

/** How long a file that cannot be reached is asked for again before the failure is shown. */
const KEEP_TRYING_MS = 12_000;

function useFleet(kind, on) {
  const [path, failed] = FILES[kind];
  const file = useApiResource(on ? path : null, failed, { external: true, wakeWindowMs: KEEP_TRYING_MS });
  const fleet = useMemo(() => {
    try {
      return file.data && createFleet(kind, file.data);
    } catch (error) {
      console.warn(error);
      return null;
    }
  }, [kind, file.data]);
  return { on, status: file.status === 'ready' && !fleet ? 'error' : file.status, error: failed, retry: file.retry, fleet: on ? fleet : null };
}

/**
 * The cars (?traffic=1, or ?traffic=live with the council's readings too) and the people (?people=1) that move along
 * the streets at the hour of `hours`. Each file is asked for when it is switched on. `here` says if any of them are in `view`.
 */
export function useMoving({ entry, update, hours, view }) {
  const cars = useFleet('cars', entry.traffic !== null);
  const people = useFleet('people', entry.people !== null);
  const { hour, day, reducedMotion: still } = hours;
  const mapState = useMemo(
    () => (cars.fleet || people.fleet ? { cars: cars.fleet, people: people.fleet, hour, day, still } : null),
    [cars.fleet, people.fleet, hour, day, still],
  );
  return {
    on: cars.on || people.on,
    still,
    here: [cars, people].some(({ fleet }) => fleet && boxesMeet(fleet.within, view)),
    cars: { ...cars, setOn: (on) => update({ traffic: on ? '1' : null }) },
    people: { ...people, setOn: (on) => update({ people: on ? '1' : null }) },
    mapState,
  };
}
