/**
 * Points a reader can give to areas with certain shops (docs/UK_RISK.md, "Shop points"). They are the reader's own
 * adjustment of the commercial score, shown apart from the model's. The rule is proved in
 * data-pipeline/uk_risk/rules/Points.lean, and the test compares it here with the answers written there.
 */
export const LIMITS = { least: -5, most: 5, perType: 3, together: 15 };
export const FIRST = [2, 2, 2, 2];
/** In the order of the counts in the files. */
export const SHOPS = [
  { id: 'vape', words: ['vape shop', 'vape shops'] },
  { id: 'phone', words: ['phone shop', 'phone shops'] },
  { id: 'centre', words: ['shopping centre', 'shopping centres'] },
  { id: 'fireworks', words: ['firework seller', 'firework sellers'] },
];
const POINTED = 'buildings';
const property = ({ id }) => `shops_${id}`;

const POINTS = /^(?:0|-?[1-5])(?:,(?:0|-?[1-5])){3}$/;
export const isPoints = (text) => POINTS.test(text);
/** `?points=2,2,2,2`, or null while the reader has given none. */
export const parsePoints = (text) => (isPoints(text ?? '') ? text.split(',').map(Number) : null);
export const formatPoints = (points) => points?.join() ?? null;

/** An area's counts as the properties the map can work with. */
export const shopProperties = (counts) => Object.fromEntries(SHOPS.map((shop, at) => [property(shop), counts?.[at] ?? 0]));
const countsOf = (area) => SHOPS.map((shop) => area[property(shop)] ?? 0);

const within = (value, least, most) => Math.max(least, Math.min(most, value));

/** The score with the points: three shops of a type count at most, and all points together move it by 15 at most. */
export function withPoints(score, points, counts) {
  const extra = points.reduce((sum, each, at) => sum + each * Math.min(counts[at], LIMITS.perType), 0);
  return within(score + within(extra, -LIMITS.together, LIMITS.together), 0, 100);
}

/** An area's score as the page shows it. Without `points`, or for homes, it is the model's. */
export function scoreOf(area, measure, points) {
  const score = area[`${measure}_score`];
  return points && measure === POINTED ? withPoints(score, points, countsOf(area)) : score;
}

/** The same rule for MapLibre, so that new points only repaint the map. */
export function scoreExpression(measure, points) {
  const score = ['get', `${measure}_score`];
  if (!points || measure !== POINTED) return score;
  const each = SHOPS.map((shop, at) => ['*', points[at], ['min', LIMITS.perType, ['get', property(shop)]]]);
  return ['max', 0, ['min', 100, ['+', score, ['max', -LIMITS.together, ['min', LIMITS.together, ['+', ...each]]]]]];
}

export const signed = (value) => (value > 0 ? `+${value}` : `${value}`.replace('-', '\u2212'));

/** "2 phone shops and 1 vape shop", or '' for none. */
export function shopsText(area) {
  const counts = countsOf(area);
  const words = SHOPS.map(({ words: [one, many] }, at) => counts[at] > 0 && `${counts[at]}\u00a0${counts[at] > 1 ? many : one}`).filter(Boolean);
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('');
}
