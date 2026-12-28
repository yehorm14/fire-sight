import FireSightMark from './FireSightMark';

function FireSightBrand({ href, onClick }) {
  const mark = (
    <>
      <FireSightMark />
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
