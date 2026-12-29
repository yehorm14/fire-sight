import { useEffect, useMemo, useState } from 'react';
import { readTile } from './roads';

const FOLDER = '/data/engines';
const known = new Map();

async function loadTile(region, name, size) {
  const address = `${FOLDER}/${region}/${name}.json`;
  if (!known.has(address)) {
    const response = await fetch(address);
    if (!response.ok) throw new Error(`${address}: ${response.status}`);
    known.set(address, readTile(await response.json(), name, size));
  }
  return known.get(address);
}

/** The roads of some files of a region, all of them or none: { status, roads, retry }. `wanted` is { region, names, size } or null. */
export function useRoads(wanted) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const request = useMemo(() => (wanted ? { ...wanted, attempt } : null), [wanted, attempt]);
  useEffect(() => {
    if (!request) return undefined;
    let left = false;
    const { region, names, size } = request;
    Promise.all(names.map((name) => loadTile(region, name, size)))
      .then((tiles) => !left && setResult({ request, status: 'ready', roads: tiles.flat() }))
      .catch((error) => {
        if (left) return;
        console.warn(error);
        setResult({ request, status: 'error', roads: null });
      });
    return () => { left = true; };
  }, [request]);
  const retry = () => setAttempt((count) => count + 1);
  if (!request) return { status: 'idle', roads: null, retry };
  return result?.request === request ? { status: result.status, roads: result.roads, retry } : { status: 'loading', roads: null, retry };
}
