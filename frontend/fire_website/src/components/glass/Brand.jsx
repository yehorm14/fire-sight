import FireSightMark from '../FireSightMark';

/** The logo in the corner: a link to the overview, except on the overview itself. */
export default function Brand({ href, onClick, inert, children }) {
  const mark = <><FireSightMark />Fire Sight</>;
  return (
    <header className="city-brand" inert={inert}>
      {href ? <a className="city-brand-pill" href={href} onClick={onClick} aria-label="Fire Sight overview">{mark}</a>
        : <span className="city-brand-pill">{mark}</span>}
      {children}
    </header>
  );
}
