import { getForecastBand } from '../../../../forecastBands';
import { wardFill } from '../../../Map/wardAppearance';
import BlocksPanel from '../../BlocksPanel';
import MapHelp from '../../MapHelp';
import PlaceMenu from '../../PlaceMenu';
import SourceCredits from '../../credits/SourceCredits';
import { yearLabel, yearProperty } from '../../fires/firesLayer';
import TrafficPanel from '../../traffic/TrafficPanel';
import { FloodChoices, FloodDetail } from './Flood';

/** Every ward's count for the chosen year, highest first: the ward menu already lists them by name. */
function Wards({ fires, nightMode, onSelect }) {
  const { wards, wardId, year } = fires;
  const count = (ward) => ward[yearProperty(year)];
  return (
    <details>
      <summary>All {wards.length} wards</summary>
      <table className="gb-wards">
        <caption>Dwelling fires {year.forecast ? 'forecast for' : 'observed in'} {yearLabel(year)}</caption>
        <thead className="city-visually-hidden">
          <tr><th scope="col">Ward</th><th scope="col">Dwelling fires</th></tr>
        </thead>
        <tbody>
          {[...wards].sort((a, b) => count(b) - count(a) || a.ward_name.localeCompare(b.ward_name)).map((ward) => (
            <tr key={ward.ward_id}>
              <th scope="row">
                <button type="button" aria-current={ward.ward_id === wardId ? 'true' : undefined} onClick={() => onSelect(ward.ward_id)}>
                  <span
                    className={`gb-dot${year.forecast ? ' gb-striped' : ''}`}
                    style={{ '--bar': wardFill(getForecastBand(count(ward)), nightMode) }}
                  />
                  {ward.ward_name}
                </button>
              </th>
              <td>{count(ward)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Everything that waits until asked for. Stays in the page when closed, since the map's keyboard help is in it. */
export default function Menu({
  open, id, usable, compact, places, hasMap, onFly, flood, wardText, mapErrors, onShow, traffic, nightMode,
  onNightModeChange, fires, onSelectWard, index,
}) {
  return (
    <div id={id} className="gb-menu" hidden={!open}>
      {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
      <div className="gb-group">
        <FloodChoices flood={flood} />
        <label className="city-toggle">
          <input type="checkbox" checked={nightMode} onChange={(event) => onNightModeChange(event.target.checked)} />
          Night mode
        </label>
        <TrafficPanel traffic={traffic} />
      </div>
      {flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
      <div className="gb-group">
        {fires.ward && fires.year && <Wards fires={fires} nightMode={nightMode} onSelect={onSelectWard} />}
        <BlocksPanel ward={fires.ward} index={index} wardText={wardText} onShow={onShow} />
        {usable && <MapHelp stacked={compact} />}
        <a className="gb-link" href={`/?view=map&ward=${fires.wardId}`}>Ward map</a>
      </div>
      <SourceCredits />
    </div>
  );
}
