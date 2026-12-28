// An eye whose upper lid flicks up into the tip of a flame. public/favicon.svg is the same drawing.
const LIDS = 'M1 40C7 28 13 21 21 17.5C30 13.5 34 8 32 0C45 6 51 13 51 21C56 26 60 32 63 40C54 55 44 62 32 62C20 62 10 55 1 40ZM11 40C17 30 24 26.5 32 26.5C40 26.5 47 30 53 40C47 50 40 53.5 32 53.5C24 53.5 17 50 11 40Z';

/** The logo on its plum disc, the same by day and by night. Its colours are in App.css. */
export default function FireSightMark() {
  return (
    <svg className="fire-sight-mark" viewBox="0 0 64 64" aria-hidden="true">
      <path fillRule="evenodd" d={LIDS} />
      <circle cx="32" cy="40" r="8.5" />
    </svg>
  );
}
