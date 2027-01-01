const LINES = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  plus: 'M12 6v12M6 12h12',
  minus: 'M6 12h12',
  fit: 'M14 5h5v5M19 5l-5 5M10 19H5v-5M5 19l5-5',
  again: 'M5 12a7 7 0 1 0 2.2-5.1M7 3v4.2h4.2',
  next: 'M7 6v12l8.5-6zM18 6v12',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM15.4 15.4L20 20',
  likely: 'M12 3c1 4 5 5.5 5 10.5a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1.5 2 2 2C12.5 9 11 6 12 3z',
  there: 'M4 20V9l6-4v15M10 20h10V11H10M14 14.5h2M14 17h2',
  comes: 'M3 16V8h10v8M13 11h4l4 3v2h-2M3 16h2M9 16h6M7 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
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
