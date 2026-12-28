// An eye whose upper lid flicks up into the tip of a flame. mark.svg is the same drawing.
const EYE = 'M1 40C7 28 13 21 21 17.5C30 13.5 34 8 32 0C45 6 51 13 51 21C56 26 60 32 63 40C54 55 44 62 32 62C20 62 10 55 1 40ZM11 40C17 30 24 26.5 32 26.5C40 26.5 47 30 53 40C47 50 40 53.5 32 53.5C24 53.5 17 50 11 40Z';

export const Mark = () => (
  <svg className="gb-mark" width="28" height="28" viewBox="0 0 64 64" aria-hidden="true">
    <path fillRule="evenodd" d={EYE} />
    <circle cx="32" cy="40" r="8.5" />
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
