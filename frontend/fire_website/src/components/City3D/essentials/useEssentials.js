import { useMemo } from 'react';
import { hold } from '../uk/mapData';
import { useCells } from '../useCells';
import { shapesOf } from './essentials';

const FILES = {
  indexUrl: '/data/places/index.json',
  cellUrl: (cell) => `/data/places/cells/${cell}.json`,
  join: (files, { kinds }) => shapesOf(files.flat(), kinds),
  failed: 'The care homes, schools and other places could not load.',
};

/** The essential places around `centre`, with ?essentials=1. Nothing is asked for while they are off. */
export function useEssentials({ entry, update, centre }) {
  const on = entry.essentials === '1';
  const places = useCells({ on, centre, ...FILES });
  const url = useMemo(() => places.data && hold('essentials', places.data), [places.data]);
  return { on, ...places, mapState: on ? url : null, setOn: (shown) => update({ essentials: shown ? '1' : null }) };
}
