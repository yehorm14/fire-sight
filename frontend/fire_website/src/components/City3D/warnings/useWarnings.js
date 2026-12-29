import { useEffect, useMemo, useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import { hold } from '../uk/mapData';
import { LIST_URL, areaUrl, warningShapes, warningsOf } from './warnings';

/** As often as the service makes a new list. */
export const REFRESH_MS = 15 * 60_000;
const EXTERNAL = { external: true };
/** Far above the longest list of a storm. */
const LIVE = { external: true, maxBytes: 8_000_000 };
const FAILED = 'The live flood warnings could not load.';

/**
 * The Environment Agency's flood warnings in force, with ?warnings=1. Nothing is asked for while they are off. When a
 * later request fails the last list stays and is called old (`stale`). `picked` is the code of the one on the card.
 * Its outline is asked for here and not by the map, whose worker keeps the content policy of the release that a browser
 * first loaded it with, and so may not know this service.
 */
export function useWarnings({ entry, update, picked }) {
  const on = entry.warnings === '1';
  const areas = useApiResource(on ? '/data/flood-warnings/areas.json' : null, FAILED, EXTERNAL);
  const live = useApiResource(on ? LIST_URL : null, FAILED, LIVE);
  const outline = useApiResource(on && picked ? areaUrl(picked) : null, FAILED, LIVE);
  const shapes = on && picked && Array.isArray(outline.data?.features) ? outline.data : null;
  const area = useMemo(() => shapes && hold('flood-warning-area', shapes), [shapes]);
  const [last, setLast] = useState({ answer: null, checked: null });
  if (on && live.data && live.data !== last.answer) setLast({ answer: live.data, checked: new Date() });
  if (!on && last.answer) setLast({ answer: null, checked: null });

  const [turn, setTurn] = useState(0);
  const { retry } = live;
  useEffect(() => {
    if (!on) return undefined;
    const timer = setTimeout(() => {
      retry();
      setTurn((count) => count + 1);
    }, REFRESH_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `retry` is new at every render, and does the same
  }, [on, turn]);

  const waiting = areas.status === 'loading';
  const list = useMemo(() => (last.answer && !waiting ? warningsOf(last.answer, areas.data) : null), [last.answer, waiting, areas.data]);
  const url = useMemo(() => list && hold('flood-warnings', warningShapes(list)), [list]);
  const mapState = useMemo(() => (on && url ? { url, area } : null), [on, url, area]);
  const wrong = last.answer && !waiting && !list;
  return {
    on,
    status: list ? 'ready' : wrong || live.status === 'error' ? 'error' : 'loading',
    list,
    areaFailed: Boolean(on && picked && !shapes && (outline.data || outline.status === 'error')),
    checked: last.checked,
    stale: Boolean(list) && live.status === 'error',
    mapState,
    retry,
    setOn: (shown) => update({ warnings: shown ? '1' : null }),
  };
}
