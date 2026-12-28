import { EVENTS_API_URL, EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from '../../config';
import { MIN_ATTENDANCE } from './eventFeed';

const EVENTS_AVAILABLE = () => EVENTS_DEMO_MODE || Boolean(EVENTS_API_URL);

function Layer({ checked, onChange, disabled, title, children }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{title}<small className="city-muted">{children}</small></span>
    </label>
  );
}

/** What can be switched on and off on the map. */
export default function MapLayers({ layers, onChange, model, premisesStatus, eventsStatus }) {
  const on = (layer) => layers.includes(layer);
  const events = EVENTS_DEMO_MODE ? 'Illustrative sample events' : EVENTS_API_URL ? 'Configured event feed' : 'Unavailable in this deployment';
  return (
    <fieldset className="explorer-layers">
      <legend className="city-visually-hidden">Map layers</legend>
      {MAP_BASEMAP_ENABLED && (
        <Layer title="Street map" checked={!on('boundaries')} onChange={(enabled) => onChange('boundaries', !enabled)}>
          Street names and landmarks
        </Layer>
      )}
      <Layer title="Ward patterns" checked={on('patterns')} onChange={(enabled) => onChange('patterns', enabled)}>
        Tells the colours apart by texture
      </Layer>
      {model && (
        <Layer title="High DataZone concentration" checked={on('concentration')} onChange={(enabled) => onChange('concentration', enabled)}>
          Shown with baseline colours
        </Layer>
      )}
      <Layer title="Sample premises" checked={on('premises')} onChange={(enabled) => onChange('premises', enabled)}>
        {['Illustrative locations', on('premises') && premisesStatus].filter(Boolean).join(' · ')}
      </Layer>
      <Layer
        title={EVENTS_API_URL && !EVENTS_DEMO_MODE ? 'Events' : 'Sample events'} checked={on('events')} disabled={!EVENTS_AVAILABLE()}
        onChange={(enabled) => onChange('events', enabled)}
      >
        {[events, EVENTS_AVAILABLE() && `Only events over ${MIN_ATTENDANCE.toLocaleString('en-GB')} expected people`,
          on('events') && eventsStatus].filter(Boolean).join(' · ')}
      </Layer>
    </fieldset>
  );
}
