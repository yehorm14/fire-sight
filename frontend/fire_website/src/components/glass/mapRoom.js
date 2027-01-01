const EDGE = 24;
// The logo and the menu button.
const TOP = 72;
// Past a piece, so that what is framed does not touch it.
const GAP = 16;
const LEAST = 120;

/**
 * The padding that keeps a framed ward in the part of the map that no glass lies over: beside the drop and above the
 * years, or above both, whichever has more room. Takes the three boxes on the screen, and that of the bar of questions
 * under the logo where there is one. On a phone with the bar of tabs the drop holds the years, and `years` is missing.
 */
export function mapRoom(map, drop, years, asked) {
  const free = ({ top, right, bottom, left }) => [map.width - left - right, map.height - top - bottom];
  const top = Math.max(TOP, asked ? asked.bottom - map.top + GAP : 0);
  const beside = { top, right: EDGE, bottom: years ? map.bottom - years.top + GAP : EDGE, left: drop.right - map.left + GAP };
  const above = { top, right: EDGE, bottom: map.bottom - Math.min(drop.top, years?.top ?? drop.top) + GAP, left: EDGE };
  const [best] = [beside, above].filter((padding) => Math.min(...free(padding)) >= LEAST)
    .sort((a, b) => free(b)[0] * free(b)[1] - free(a)[0] * free(a)[1]);
  return best ?? { top: EDGE, right: EDGE, bottom: EDGE, left: EDGE };
}
