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

/** The one-column layout, where the page scrolls and the map is a block in it. */
export const STACKED = '(max-width: 960px)';
