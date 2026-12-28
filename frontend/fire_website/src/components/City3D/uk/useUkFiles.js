import { useEffect, useMemo, useRef, useState } from 'react';
import { startTimeLimit } from '../../../startTimeLimit';
import { useApiResource } from '../../../useApiResource';
import { NATIONS, councilAreas, councilIndex, councilShapes } from './ukRisk';

const ROOT = '/data/uk-risk';
const SHAPES = `${ROOT}/shapes-1`;
const FAILED = 'The UK risk scores could not load.';
const EXTERNAL = { external: true };
const TIMEOUT_MS = 20_000;

async function readJson(path, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`${path} could not load.`);
  return response.json();
}

/** The release in use and its councils, asked for once `active`. */
export function useUkIndex(active) {
  const current = useApiResource(active ? `${ROOT}/current.json` : null, FAILED, EXTERNAL);
  const folder = current.data?.release ? `${ROOT}/${current.data.release}` : null;
  const inFolder = (path) => folder && `${folder}/${path}`;
  const manifest = useApiResource(inFolder('manifest.json'), FAILED, EXTERNAL);
  const england = useApiResource(inFolder('england/councils.json'), FAILED, EXTERNAL);
  const scotland = useApiResource(inFolder('scotland/councils.json'), FAILED, EXTERNAL);
  const wales = useApiResource(inFolder('wales/councils.json'), FAILED, EXTERNAL);
  const northernIreland = useApiResource(inFolder('northern_ireland/councils.json'), FAILED, EXTERNAL);
  const outlines = useApiResource(folder && `${SHAPES}/councils.json`, FAILED, EXTERNAL);

  const files = [current, manifest, england, scotland, wales, northernIreland, outlines];
  const data = useMemo(() => {
    const councilFiles = [england.data, scotland.data, wales.data, northernIreland.data];
    if (!manifest.data?.nations || !outlines.data?.features || !councilFiles.every(Array.isArray)) return null;
    const councils = councilIndex(Object.fromEntries(NATIONS.map(({ id }, at) => [id, councilFiles[at]])));
    return { folder, manifest: manifest.data, councils, shapes: councilShapes(outlines.data, councils) };
  }, [folder, manifest.data, england.data, scotland.data, wales.data, northernIreland.data, outlines.data]);
  const broken = files.filter(({ status }) => status === 'error');
  const wrong = !data && files.every(({ status }) => status === 'ready');
  return {
    status: data ? 'ready' : broken.length || wrong ? 'error' : 'loading',
    data,
    error: FAILED,
    retry: () => (broken.length ? broken : files).forEach((file) => file.retry()),
  };
}

const NONE = { folder: null, areas: new Map(), failed: new Set() };

/** The areas of the `wanted` councils, as they arrive. What has been read stays read while the page is open. */
export function useUkAreas(index, wanted) {
  const [kept, setKept] = useState(NONE);
  const store = kept.folder === index?.folder ? kept : NONE;
  const loading = useRef(new Map());
  const list = wanted.join();

  useEffect(() => {
    if (!index) return;
    const { folder, councils } = index;
    const change = (edit) => setKept((before) => {
      const next = before.folder === folder ? { ...before, areas: new Map(before.areas), failed: new Set(before.failed) }
        : { folder, areas: new Map(), failed: new Set() };
      edit(next);
      return next;
    });
    const now = new Set(list ? list.split(',') : []);
    for (const [code, controller] of loading.current) if (!now.has(code)) controller.abort();
    for (const code of now) {
      if (store.areas.has(code) || store.failed.has(code) || loading.current.has(code) || !councils.has(code)) continue;
      const controller = new AbortController();
      loading.current.set(code, controller);
      const { nation } = councils.get(code);
      let late = false;
      const stop = startTimeLimit(TIMEOUT_MS, () => {
        late = true;
        controller.abort();
      });
      Promise.all([`${folder}/${nation}/${code}.json`, `${SHAPES}/${nation}/${code}.json`].map((path) => readJson(path, controller.signal)))
        .then(([table, shapes]) => {
          const areas = councilAreas(code, table, shapes);
          change((next) => next.areas.set(code, areas));
        })
        .catch((error) => {
          // Left before it came: it is asked for again when the map comes back.
          if (controller.signal.aborted && !late) return;
          console.warn(error);
          change((next) => next.failed.add(code));
        })
        .finally(() => {
          stop();
          if (loading.current.get(code) === controller) loading.current.delete(code);
        });
      }
  }, [index, list, store]);

  useEffect(() => {
    const requests = loading.current;
    return () => {
      for (const controller of requests.values()) controller.abort();
      requests.clear();
    };
  }, []);

  return {
    areas: store.areas,
    failed: wanted.some((code) => store.failed.has(code)),
    retry: () => setKept((before) => ({ ...before, failed: new Set() })),
  };
}
