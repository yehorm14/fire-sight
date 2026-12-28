/**
 * A block seen from above, as on the map. Its walls make an F, and the lit storey is the fire.
 * The same shape as mark.svg, drawn here so that it takes the colours of the tile it is on.
 */
export const Mark = () => (
  <svg className="ts-mark" width="28" height="28" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M34 2L60 9.8L30 18.8L4 11zM4 15.4L28 22.6V61.4L4 54.2zM32 43.8L49 38.7V56.3L32 61.4z" />
    <path className="ts-lit" d="M32 22.6L60 14.2V31.2L32 39.6z" />
  </svg>
);

const LINES = {
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  next: 'M7 6v12l8.5-6zM18 6v12',
};
const SOLID = new Set(['play', 'next']);

export const Icon = ({ name }) => (
  <svg
    width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2.4"
    strokeLinecap="round" strokeLinejoin="round" fill={SOLID.has(name) ? 'currentColor' : 'none'}
  >
    <path d={LINES[name]} />
  </svg>
);
