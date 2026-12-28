const EDGE = 24;
// The logo and the menu button.
const TOP = 72;
// Past a piece, so that what is framed does not touch it.
const GAP = 16;
const LEAST = 120;

/**
 * The padding that keeps a framed ward in the part of the map that no glass lies over: beside the drop and above the
 * years, or above both, whichever has more room. Takes the three boxes on the screen.
 */
export function mapRoom(map, drop, years) {
  const free = ({ top, right, bottom, left }) => [map.width - left - right, map.height - top - bottom];
  const beside = { top: TOP, right: EDGE, bottom: map.bottom - years.top + GAP, left: drop.right - map.left + GAP };
  const above = { top: TOP, right: EDGE, bottom: map.bottom - Math.min(drop.top, years.top) + GAP, left: EDGE };
  const [best] = [beside, above].filter((padding) => Math.min(...free(padding)) >= LEAST)
    .sort((a, b) => free(b)[0] * free(b)[1] - free(a)[0] * free(a)[1]);
  return best ?? { top: EDGE, right: EDGE, bottom: EDGE, left: EDGE };
}

/** The same for the page around a Leaflet map, less the menu where it stands open beside it. */
export function openRoom(container) {
  const box = (selector) => container.closest('.city-main')?.querySelector(selector)?.getBoundingClientRect();
  const drop = box('.city-drop');
  const years = box('.city-periods');
  if (!drop?.width) return { top: EDGE, right: EDGE, bottom: EDGE, left: EDGE };
  const map = container.getBoundingClientRect();
  const sheet = box('.city-panels');
  const covered = sheet?.width ? map.right - sheet.left : 0;
  const room = mapRoom(
    { width: map.width - covered, height: map.height, left: map.left, bottom: map.bottom },
    drop,
    years?.height ? years : { top: map.bottom - EDGE },
  );
  return { ...room, right: room.right + covered };
}
