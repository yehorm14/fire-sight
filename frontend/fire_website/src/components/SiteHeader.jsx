// The shape of public/favicon.svg: a flame with the eye of a map pin. Drawn here so that it takes the header's colours.
const FLAME = 'M13.2 1.2c.5 3.6 6.9 6.5 6.9 13.1a8.1 8.5 0 0 1-16.2 0c0-3 1.5-5.2 3.2-6.9.3 1.5 1 2.5 2.1 3.1-.1-3.3 1.1-6.7 4-8.8zM12 10.9a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 1 0 0-7.4z';

function FireSightBrand({ href, onClick }) {
  const mark = (
    <>
      <svg className="site-brand-mark" width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d={FLAME} />
      </svg>
      <span>Fire Sight</span>
    </>
  );

  return href
    ? <a className="site-brand" href={href} onClick={onClick} aria-label="Fire Sight overview">{mark}</a>
    : <span className="site-brand">{mark}</span>;
}

export default function SiteHeader({ overviewHref, onOverview, headingRef, nightMode, onNightModeChange, title = 'Glasgow ward map', children }) {
  return (
    <header className={`site-header${overviewHref ? ' site-header-map' : ''}`}>
      <div className="site-header-inner">
        <div className="site-header-brand">
          <FireSightBrand href={overviewHref} onClick={onOverview} />
          {overviewHref && <h1 ref={headingRef} tabIndex={-1}>{title}</h1>}
        </div>
        <div className="site-header-controls">
          <label className="site-night-toggle">
            <input type="checkbox" checked={nightMode} onChange={(event) => onNightModeChange(event.target.checked)} />
            <span>Night mode</span>
          </label>
          {children}
        </div>
      </div>
    </header>
  );
}
