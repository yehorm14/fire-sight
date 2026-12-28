import { useEffect, useState, useSyncExternalStore } from 'react';
import { yearProperty } from './firesLayer';

export const DEFAULT_WARD = 'S13002976'; // Anderston/City/Yorkhill, which holds most of the centre.
const PLAY_MS = 800;
const NO_YEARS = [];
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function watchMotion(onChange) {
  const media = window.matchMedia?.(REDUCED_MOTION);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}
const prefersReducedMotion = () => window.matchMedia?.(REDUCED_MOTION).matches ?? false;

/** The chosen ward and year, from the URL. `wards` is null until wards.geojson has loaded. Nothing plays while `hidden`. */
export function useFires({ wards, entry, update, hidden = false }) {
  const [started, setPlaying] = useState(false);
  // With reduced motion nothing advances by itself: the play button steps one year instead.
  const reducedMotion = useSyncExternalStore(watchMotion, prefersReducedMotion);
  const playing = started && !reducedMotion && !hidden;
  if (started && !playing) setPlaying(false);
  const years = wards?.years ?? NO_YEARS;
  const latest = years.findLastIndex(({ forecast }) => !forecast);
  const chosen = years.findIndex(({ year }) => year.startsWith(entry.year));
  const index = chosen >= 0 ? chosen : latest;
  const year = years[index] ?? null;
  const list = wards?.features.map(({ properties }) => properties) ?? [];
  const ward = list.find(({ ward_id: id }) => id === entry.ward)
    ?? list.find(({ ward_id: id }) => id === DEFAULT_WARD) ?? list[0] ?? null;
  const wardId = ward?.ward_id ?? entry.ward ?? DEFAULT_WARD;
  const counts = ward ? years.map((item) => ward[yearProperty(item)]) : [];
  const scale = list.length ? Math.max(...list.flatMap((item) => years.map((step) => item[yearProperty(step)]))) : 1;

  const show = (next) => update({ year: next === latest ? null : years[next].year.slice(0, 4) });
  // The default ward is written out too: Back to an entry that names no ward shows that entry's camera
  // instead, which may still be the one of the view that was left.
  const selectWard = (id) => update({ ward: id }, { push: true });
  // A pick on the map does not move it, so one in the ward already selected changes nothing.
  const pickWard = (id) => {
    if (id !== wardId) selectWard(id);
  };

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => {
      const next = index + 1;
      if (next >= years.length) setPlaying(false);
      else update({ year: next === latest ? null : years[next].year.slice(0, 4) });
    }, PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, index, latest, years, update]);

  return {
    years, index, year, wards: list, ward, wardId, counts, scale, playing, reducedMotion, selectWard, pickWard,
    select: (next) => {
      setPlaying(false);
      show(next);
    },
    togglePlay: () => {
      if (reducedMotion) {
        show((index + 1) % years.length);
        return;
      }
      if (!playing && index === years.length - 1) show(0);
      setPlaying(!playing);
    },
  };
}
