const PATHS = {
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M9 5l7 7-7 7',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z',
};
const SOLID = {
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z',
  next: 'M6 5.5v13l9-6.5zM16 5.5h2.5v13H16z',
};

export default function Icon({ name }) {
  return (
    <svg className="tl-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[name]
        ? <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        : <path d={SOLID[name]} fill="currentColor" />}
    </svg>
  );
}
