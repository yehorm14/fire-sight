import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApiResource } from '../../useApiResource';

const TIMEOUT_MS = 20_000;
const NONE = { list: null, data: null };

/** The map tile a place is in and the eight around it, as "x-y". */
export function cellsAround([lon, lat], zoom) {
  const size = 2 ** zoom;
  const angle = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * size);
  const y = Math.floor(((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * size);
  return [-1, 0, 1].flatMap((across) => [-1, 0, 1].map((down) => `${x + across}-${y + down}`));
}

/**
 * Data that lies in one file for each map tile, from the tiles around `centre`. Nothing is asked for while it is not `on`.
 * `indexUrl` is the file with the zoom and the tiles that have a file, and `join(files, index)` makes one of the files read.
 */
export function useCells({ on, indexUrl, cellUrl, centre, join, failed: message }) {
  const file = useApiResource(on ? indexUrl : null, message, { external: true });
  const index = file.data?.cells && file.data.zoom ? file.data : null;
  const known = useMemo(() => new Set(index?.cells), [index]);
  const list = on && index ? cellsAround(centre, index.zoom).filter((cell) => known.has(cell)).join() : null;

  const read = useRef(new Map());
  const [loaded, setLoaded] = useState(NONE);
  const [failed, setFailed] = useState(null);
  const waiting = list !== null && loaded.list !== list && failed !== list;
  useEffect(() => {
    if (!waiting) return undefined;
    let left = false;
    const readCell = async (cell) => {
      if (!read.current.has(cell)) {
        const response = await fetch(cellUrl(cell), { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) throw new Error(`${cellUrl(cell)} could not load.`);
        read.current.set(cell, await response.json());
      }
      return read.current.get(cell);
    };
    Promise.all(list ? list.split(',').map(readCell) : []).then((files) => {
      if (!left) setLoaded({ list, data: join(files, index) });
    }).catch((error) => {
      if (left) return;
      console.warn(error);
      setFailed(list);
    });
    return () => { left = true; };
  }, [waiting, list, index, cellUrl, join]);

  const broken = file.status === 'error' || (file.status === 'ready' && !index);
  const { retry: retryIndex } = file;
  const retry = useCallback(() => {
    setFailed(null);
    if (broken) retryIndex();
  }, [broken, retryIndex]);
  return {
    status: broken || (list !== null && failed === list) ? 'error' : list !== null && loaded.list === list ? 'ready' : 'loading',
    /** Until the next ones are there, the data around the last spot stays. */
    data: loaded.data,
    retry,
  };
}
