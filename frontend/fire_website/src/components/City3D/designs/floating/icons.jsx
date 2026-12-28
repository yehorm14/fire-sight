// The shape in SiteHeader.jsx, copied so that it takes this design's colours.
const FLAME = 'M13.2 1.2c.5 3.6 6.9 6.5 6.9 13.1a8.1 8.5 0 0 1-16.2 0c0-3 1.5-5.2 3.2-6.9.3 1.5 1 2.5 2.1 3.1-.1-3.3 1.1-6.7 4-8.8zM12 10.9a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 1 0 0-7.4z';

export const Flame = () => (
  <svg className="fl-flame" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
    <path fillRule="evenodd" d={FLAME} />
  </svg>
);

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
