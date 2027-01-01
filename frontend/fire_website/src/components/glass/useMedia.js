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
/**
 * A phone held upright or on its side: the questions and the menu are tabs along one edge, and one card holds the choices.
 * Not the window zoomed to about 400%, which has no height for a bar that stays.
 */
export const BAR = '(max-width: 699px) and (min-height: 480px), (min-width: 560px) and (max-width: 960px) and (max-height: 479px)';
