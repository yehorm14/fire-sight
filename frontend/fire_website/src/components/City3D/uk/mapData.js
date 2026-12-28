/**
 * Large shapes go to MapLibre by an address of our own. Given as data they would be copied and compared, point by
 * point, at every change of the style.
 */
export const PROTOCOL = 'uk-risk';
/** MapLibre may still be reading one set of shapes when the next takes its place. */
const KEPT = 4;

const held = new Map();
let count = 0;

/** An address for `data`, the same one each time. Only the last few of each `name` are kept. */
export function hold(name, data) {
  const list = held.get(name) ?? [];
  const known = list.find((item) => item.data === data);
  if (known) return known.url;
  count += 1;
  const url = `${PROTOCOL}://${name}/${count}`;
  held.set(name, [...list, { url, data }].slice(-KEPT));
  return url;
}

/** What MapLibre's addProtocol asks for. An address no longer kept is of a picture nobody waits for. */
export const answer = async ({ url }) => ({
  data: [...held.values()].flat().find((item) => item.url === url)?.data ?? { type: 'FeatureCollection', features: [] },
});
