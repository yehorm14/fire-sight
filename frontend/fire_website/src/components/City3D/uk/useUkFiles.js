import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startTimeLimit } from '../../../startTimeLimit';
import { useApiResource } from '../../../useApiResource';
import { readBorough } from './london';
import { NATIONS, councilAreas, councilIndex, councilShapes, exactOutlines } from './ukRisk';

const ROOT = '/data/uk-risk';
const SHAPES = `${ROOT}/shapes-1`;
const EXACT_SHAPES = `${ROOT}/shapes-near-1`;
/** Of this many councils the exact outlines are kept: they are large in memory. */
const MOST_EXACT = 24;
const BUILDINGS = '/data/uk-risk-buildings';
const FAILED = 'The UK risk scores could not load.';
const EXTERNAL = { external: true };
const TIMEOUT_MS = 20_000;

export async function readJson(path, signal) {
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

const NONE = { folder: null, files: new Map(), failed: new Set() };
const NOTHING = async () => null;

/**
 * What `read(code, signal)` gives for the `wanted` codes, as it arrives. What has been read stays read while the page is
 * open and `folder` is the same, but for the oldest that are not wanted now when there are more than `most`. `read` must
 * be the same function until then.
 */
export function useFilesByCode(folder, wanted, read, most = Infinity) {
  const [kept, setKept] = useState(NONE);
  const store = kept.folder === folder ? kept : NONE;
  /** The requests whose end `store` does not show yet, by code. */
  const loading = useRef(new Map());
  const latest = useRef(new Set());
  const list = wanted.join();

  useEffect(() => {
    if (!folder) return;
    const change = (edit) => setKept((before) => {
      const next = before.folder === folder ? { ...before, files: new Map(before.files), failed: new Set(before.failed) }
        : { folder, files: new Map(), failed: new Set() };
      edit(next);
      return next;
    });
    const now = new Set(list ? list.split(',') : []);
    latest.current = now;
    const isSettled = (code) => store.files.has(code) || store.failed.has(code);
    for (const [code, controller] of loading.current) {
      if (!now.has(code)) controller.abort();
      if (isSettled(code) || controller.signal.aborted) loading.current.delete(code);
    }
    for (const code of now) {
      if (isSettled(code) || loading.current.has(code)) continue;
      const controller = new AbortController();
      loading.current.set(code, controller);
      let late = false;
      const stop = startTimeLimit(TIMEOUT_MS, () => {
        late = true;
        controller.abort();
      });
      read(code, controller.signal)
        .then((file) => change((next) => {
          next.files.set(code, file);
          for (const old of [...next.files.keys()].filter((key) => !latest.current.has(key)).slice(0, Math.max(0, next.files.size - most))) next.files.delete(old);
        }))
        .catch((error) => {
          const leftBeforeItCame = controller.signal.aborted && !late;
          if (leftBeforeItCame) return;
          console.warn(error);
          change((next) => next.failed.add(code));
        })
        .finally(stop);
    }
  }, [folder, list, store, read, most]);

  useEffect(() => {
    const requests = loading.current;
    return () => {
      for (const controller of requests.values()) controller.abort();
      requests.clear();
    };
  }, []);

  return {
    files: store.files,
    /** The codes that could not load. */
    lost: store.failed,
    failed: wanted.some((code) => store.failed.has(code)),
    retry: () => setKept((before) => ({ ...before, failed: new Set() })),
  };
}

/** The areas of the `wanted` councils, with their numbers. */
export function useUkAreas(index, wanted) {
  const read = useMemo(() => (index ? async (code, signal) => {
    const file = `${index.councils.get(code).nation}/${code}.json`;
    const [table, shapes] = await Promise.all([index.folder, SHAPES].map((folder) => readJson(`${folder}/${file}`, signal)));
    return councilAreas(code, table, shapes);
  } : NOTHING), [index]);
  return useFilesByCode(index?.folder ?? null, wanted, read);
}

/** The exact outlines of the small areas of the `wanted` councils, by council: { files: Map of { area: geometry } }. */
export function useExactOutlines(index, wanted) {
  const read = useMemo(() => (index
    ? async (code, signal) => exactOutlines(await readJson(`${EXACT_SHAPES}/${index.councils.get(code).nation}/${code}.json`, signal)) : NOTHING), [index]);
  return useFilesByCode(index ? EXACT_SHAPES : null, wanted, read, MOST_EXACT);
}

const NAMES = `${ROOT}/names-1`;
/** Their small areas are only a council and a code, so they are called after the wards they lie in. */
const NAMED_BY_WARD = ['england', 'wales'];

/** The wards of the small areas of the `wanted` councils, by council: { files: Map of { area: ward } }. */
export function useAreaNames(index, wanted) {
  const read = useMemo(() => (index ? async (code, signal) => {
    const wards = await readJson(`${NAMES}/${index.councils.get(code).nation}/${code}.json`, signal);
    return Object.fromEntries(Object.entries(wards).flatMap(([ward, areas]) => areas.map((area) => [area, ward])));
  } : NOTHING), [index]);
  return useFilesByCode(index ? NAMES : null, wanted.filter((code) => NAMED_BY_WARD.includes(index?.councils.get(code)?.nation)), read);
}

/** London's levels for single buildings: { manifest, files, failed, retry }, asked for once a borough is wanted. */
export function useBoroughs(wanted) {
  const current = useApiResource(wanted.length ? `${BUILDINGS}/current.json` : null, FAILED, EXTERNAL);
  const [release, setRelease] = useState(null);
  if (current.data?.release && current.data.release !== release) setRelease(current.data.release);
  const folder = release && `${BUILDINGS}/${release}`;
  const manifest = useApiResource(folder && `${folder}/manifest.json`, FAILED, EXTERNAL);
  const read = useCallback(async (code, signal) => readBorough(await readJson(`${folder}/london/${code}.json`, signal)), [folder]);
  const boroughs = useFilesByCode(folder, wanted, read);
  const broken = [current, manifest].filter(({ status }) => status === 'error');
  return {
    manifest: manifest.data?.levels ? manifest.data : null,
    files: boroughs.files,
    failed: wanted.length > 0 && (boroughs.failed || broken.length > 0),
    retry: () => {
      broken.forEach((file) => file.retry());
      boroughs.retry();
    },
  };
}
