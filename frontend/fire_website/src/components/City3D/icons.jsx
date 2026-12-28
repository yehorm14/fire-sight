const LINES = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  next: 'M7 6v12l8.5-6zM18 6v12',
};
const SOLID = new Set(['play', 'next']);

export const Icon = ({ name }) => (
  <svg
    width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" fill={SOLID.has(name) ? 'currentColor' : 'none'}
  >
    <path d={LINES[name]} />
  </svg>
);
