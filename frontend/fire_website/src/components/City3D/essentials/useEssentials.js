import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hold } from '../uk/mapData';
import { cellsAround, shapesOf } from './essentials';

const ROOT = '/data/places';
const FAILED = 'The care homes, schools and other places could not load.';
const TIMEOUT_MS = 20_000;
const NONE = { list: null, data: null };

async function readCell(cell) {
  const response = await fetch(`${ROOT}/cells/${cell}.json`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${cell} could not load.`);
  return response.json();
}

/** The essential places around `centre`, with ?essentials=1. Nothing is asked for while they are off. */
export function useEssentials({ entry, update, centre }) {
  const on = entry.essentials === '1';
  const file = useApiResource(on ? `${ROOT}/index.json` : null, FAILED, { external: true });
  const index = file.data?.cells && file.data.kinds ? file.data : null;
  const known = useMemo(() => new Set(index?.cells), [index]);
  const list = on && index ? cellsAround(centre, index.zoom).filter((cell) => known.has(cell)).join() : null;
  const kinds = index?.kinds;

  const read = useRef(new Map());
  const [loaded, setLoaded] = useState(NONE);
  const [failed, setFailed] = useState(null);
  const waiting = list !== null && loaded.list !== list && failed !== list;
  useEffect(() => {
    if (!waiting) return undefined;
    let left = false;
    const rowsOf = async (cell) => {
      if (!read.current.has(cell)) read.current.set(cell, await readCell(cell));
      return read.current.get(cell);
    };
    Promise.all(list ? list.split(',').map(rowsOf) : []).then((rows) => {
      if (!left) setLoaded({ list, data: shapesOf(rows.flat(), kinds) });
    }).catch((error) => {
      if (left) return;
      console.warn(error);
      setFailed(list);
    });
    return () => { left = true; };
  }, [waiting, list, kinds]);

  /** Until the next ones are there, the places around the last spot stay. */
  const { data } = loaded;
  const url = useMemo(() => data && hold('essentials', data), [data]);
  const broken = file.status === 'error' || (file.status === 'ready' && !index);
  return {
    on,
    status: broken || (list !== null && failed === list) ? 'error' : list !== null && loaded.list === list ? 'ready' : 'loading',
    data,
    retry: () => {
      setFailed(null);
      if (broken) file.retry();
    },
    mapState: on ? url : null,
    setOn: (shown) => update({ essentials: shown ? '1' : null }),
  };
}
