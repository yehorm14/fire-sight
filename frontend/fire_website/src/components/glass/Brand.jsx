import FireSightMark from '../FireSightMark';

/** The logo in the corner: a link to the map as it opens. */
export default function Brand({ inert, children }) {
  return (
    <header className="city-brand" inert={inert}>
      <a className="city-brand-pill" href="/"><FireSightMark />Fire Sight</a>
      {children}
    </header>
  );
}
