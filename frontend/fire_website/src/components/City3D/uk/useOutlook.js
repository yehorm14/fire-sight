import { useCallback, useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { councilsAheadUrl, withChances } from './outlook';
import { readJson, useFilesByCode } from './useUkFiles';

const ROOT = '/data/uk-risk';
const FOLDER = `${ROOT}/outlook-1`;
const FAILED = 'The years ahead could not load.';
const EXTERNAL = { external: true };
const NONE = [];

/**
 * The 5 to 20 years after the forecast in use. `index` is the `data` of useUkIndex, or null while it is not wanted. They
 * belong to one release: with another one `manifest` stays null, and the page offers no years ahead.
 * Their numbers are asked for once `years` is set, for the `wanted` councils.
 */
export function useOutlook(index, years, wanted) {
  const about = useApiResource(index ? `${FOLDER}/manifest.json` : null, FAILED, EXTERNAL);
  const manifest = about.data?.release && index?.folder === `${ROOT}/${about.data.release}` ? about.data : null;
  const on = manifest !== null && years !== null;
  const councils = useApiResource(on ? `${FOLDER}/councils.json` : null, FAILED, EXTERNAL);
  const read = useCallback(async (code, signal) => (await readJson(`${FOLDER}/${index.councils.get(code).nation}/${code}.json`, signal)).areas, [index]);
  const areas = useFilesByCode(on ? FOLDER : null, on ? wanted : NONE, read);
  const councilsUrl = useMemo(() => (index && councils.data ? councilsAheadUrl(index.shapes, councils.data) : null), [index, councils.data]);
  const broken = [about, councils].filter(({ status }) => status === 'error');
  return {
    manifest,
    councils: councils.data ?? null,
    councilsUrl,
    areas: areas.files,
    failed: years !== null && (areas.failed || broken.length > 0),
    retry: () => {
      broken.forEach((file) => file.retry());
      areas.retry();
    },
  };
}

/** Those of the councils' `files` whose years ahead have come too, with the chances in them. */
export const useAreasAhead = (files, ahead, on) => useMemo(
  () => (on ? new Map([...files].filter(([code]) => ahead.has(code)).map(([code, features]) => [code, withChances(features, ahead.get(code))])) : files),
  [files, ahead, on],
);
