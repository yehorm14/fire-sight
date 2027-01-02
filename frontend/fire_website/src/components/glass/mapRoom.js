const EDGE = 24;
// The logo and the menu button.
const TOP = 72;
// Past a piece, so that what is framed does not touch it.
const GAP = 16;
const LEAST = 120;
/** Around a pressed place, past the card that lies over the map. */
const PICK_BESIDE = 30;
const PICK_ABOVE = 60;

/**
 * The padding that keeps a framed ward in the part of the map that no glass lies over: beside the drop and above the
 * years, or above both, whichever has more room. Takes the three boxes on the screen, and that of the bar of questions
 * under the logo where there is one. On a phone with the bar of tabs the drop holds the years, and `years` is missing. In
 * Glasgow it is a box without a size there while a card is open, which hides the strip.
 */
export function mapRoom(map, drop, strip, asked) {
  const years = strip?.height ? strip : null;
  const free = ({ top, right, bottom, left }) => [map.width - left - right, map.height - top - bottom];
  const top = Math.max(TOP, asked ? asked.bottom - map.top + GAP : 0);
  const beside = { top, right: EDGE, bottom: years ? map.bottom - years.top + GAP : EDGE, left: drop.right - map.left + GAP };
  const above = { top, right: EDGE, bottom: map.bottom - Math.min(drop.top, years?.top ?? drop.top) + GAP, left: EDGE };
  const [best] = [beside, above].filter((padding) => Math.min(...free(padding)) >= LEAST)
    .sort((a, b) => free(b)[0] * free(b)[1] - free(a)[0] * free(a)[1]);
  return best ?? { top: EDGE, right: EDGE, bottom: EDGE, left: EDGE };
}

/**
 * Where a pressed place has to lie to be seen with its card in the drop: above it, or beside it where the map has more room there.
 * `grows` is the share of the map's height that the card will take once all its numbers are there, or 0 for one that stays as it is.
 */
export function pickRoom(map, drop, grows = 0) {
  if (map.right - drop.right > drop.top - map.top) return { left: drop.right - map.left + PICK_BESIDE };
  return { bottom: Math.min(drop.top, drop.bottom - grows * map.height) - map.top - PICK_ABOVE };
}
