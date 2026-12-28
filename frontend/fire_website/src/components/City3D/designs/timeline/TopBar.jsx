import Icon from './Icon';

// The flame of SiteHeader.
const FLAME = 'M13.2 1.2c.5 3.6 6.9 6.5 6.9 13.1a8.1 8.5 0 0 1-16.2 0c0-3 1.5-5.2 3.2-6.9.3 1.5 1 2.5 2.1 3.1-.1-3.3 1.1-6.7 4-8.8zM12 10.9a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 1 0 0-7.4z';

export default function TopBar({ inert, fires, onSelectWard, nightMode, onNightModeChange, children }) {
  return (
    <header className="tl-bar" inert={inert}>
      <a className="tl-brand" href="/" aria-label="Fire Sight overview">
        <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d={FLAME} /></svg>
        <span>Fire Sight</span>
      </a>
      <h1 className="city-visually-hidden">Glasgow in 3D</h1>
      {fires?.ward && (
        <select className="tl-ward" aria-label="Ward" value={fires.wardId} onChange={(event) => onSelectWard(event.target.value)}>
          {[...fires.wards].sort((a, b) => a.ward_name.localeCompare(b.ward_name)).map((item) => (
            <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>
          ))}
        </select>
      )}
      <div className="tl-bar-end">
        {children}
        <button
          type="button" className="tl-bar-button tl-night" aria-label="Night mode" title="Night mode"
          aria-pressed={nightMode} onClick={() => onNightModeChange(!nightMode)}
        >
          <Icon name="moon" />
        </button>
      </div>
    </header>
  );
}
