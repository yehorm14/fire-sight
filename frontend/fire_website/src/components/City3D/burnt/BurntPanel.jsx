import LayerStatus from '../LayerStatus';
import { monthLabel } from './burnt';
import { burntColors } from './burntLayer';
import '../sites/sites.css';
import './burnt.css';

export function BurntToggle({ burnt }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={burnt.on} onChange={(event) => burnt.setOn(event.target.checked)} />
      Burnt ground (Scotland)
    </label>
  );
}

/** What the dark patches mean, beside the map. */
export function BurntKey({ burnt, nightMode }) {
  const { fill, opacity, line } = burntColors(nightMode);
  return (
    <div className="burnt-key" role="group" aria-label="Burnt ground key">
      {burnt.status === 'loading' && <p>Loading the burnt ground…</p>}
      {burnt.status === 'error' && <p role="status">The burnt ground could not load. Try again from the menu.</p>}
      {burnt.status === 'ready' && (
        <>
          <p>
            <svg className="burnt-patch" viewBox="0 0 20 16" aria-hidden="true"><rect x="1" y="1" width="18" height="14" rx="3" fill={fill} fillOpacity={opacity} stroke={line} strokeWidth="2" /></svg>
            Burnt since 2018 (Scotland only)
          </p>
          <p className="city-muted">Wildfires and planned heather burning, 5 hectares or more. © NatureScot</p>
        </>
      )}
    </div>
  );
}

/** The largest wildfires, for those who don't use the map. */
export function BurntList({ burnt, onShow }) {
  const { fires, status, retry } = burnt;
  return (
    <details>
      <summary>Scotland’s largest wildfires since 2018</summary>
      <LayerStatus status={status} loading="Loading the burnt ground…" error="The burnt ground could not load." onRetry={retry}>
        {fires && (
          <ul className="city-nearest">
            {fires.map((fire) => (
              <li key={fire.id}>
                <button type="button" className="city-link" disabled={!onShow} onClick={() => onShow(fire)}>{fire.name}</button>
                <span>{monthLabel(fire.date, 'short')}, {fire.area.toLocaleString('en-GB')} ha</span>
              </li>
            ))}
          </ul>
        )}
      </LayerStatus>
      <p className="city-muted">Only those that NatureScot mapped as wildfires and that have a name. Some fires are missing, because clouds hid them.</p>
    </details>
  );
}
