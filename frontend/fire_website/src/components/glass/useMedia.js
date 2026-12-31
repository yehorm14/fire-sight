import { useSyncExternalStore } from 'react';

/** True while the media query matches. False where matchMedia is missing (tests). */
export function useMedia(query) {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener('change', onChange);
      return () => media?.removeEventListener('change', onChange);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}

/** A small screen, where the open menu covers the map. */
export const COMPACT = '(max-width: 960px)';
/** A window zoomed to about 400%, too low for glass over the map: the page scrolls and the map is a block in it. */
export const PAGE_SCROLLS = '(max-width: 559px) and (max-height: 479px)';
