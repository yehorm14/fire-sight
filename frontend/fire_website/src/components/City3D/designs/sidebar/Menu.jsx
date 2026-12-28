import SourceCredits from '../../credits/SourceCredits';
import FloodPanel from '../../flood/FloodPanel';
import TrafficPanel from '../../traffic/TrafficPanel';
import MapHelp from './MapHelp';

export default function Menu({
  hidden, compact, nightMode, onNightModeChange, places, hasMap, usable, onFly, wardId, flood, traffic, wardText, mapErrors, onShow,
}) {
  return (
    <section id="sb-menu" className="sb-menu" aria-label="Menu" hidden={hidden}>
      {usable && (
        <div className="sb-places" role="group" aria-labelledby="sb-places-title">
          <h2 id="sb-places-title">Fly to</h2>
          {places.map((place) => (
            <button key={place.name} type="button" className="city-button" disabled={!hasMap} onClick={() => onFly(place)}>{place.name}</button>
          ))}
        </div>
      )}
      <label className="city-toggle">
        <input type="checkbox" checked={nightMode} onChange={(event) => onNightModeChange(event.target.checked)} />
        Night mode
      </label>
      <FloodPanel flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />
      <TrafficPanel traffic={traffic} />
      {usable && <MapHelp stacked={compact} />}
      <a className="sb-row" href={`/?view=map&ward=${wardId}`}>Ward map</a>
      <SourceCredits />
    </section>
  );
}
