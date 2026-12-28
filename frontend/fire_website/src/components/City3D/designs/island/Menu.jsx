import BlocksPanel from '../../BlocksPanel';
import MapHelp from '../../MapHelp';
import PlaceMenu from '../../PlaceMenu';
import SourceCredits from '../../credits/SourceCredits';
import TrafficPanel from '../../traffic/TrafficPanel';
import { FloodChoices, FloodDetail } from './Flood';

/** Everything that waits until asked for: what changes the map at the left, what explains it at the right. */
export default function Menu({
  usable, compact, places, hasMap, onFly, flood, wardText, mapErrors, onShow, traffic, nightMode, onNightModeChange, fires, index,
}) {
  return (
    <>
      <div>
        {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
        <FloodChoices flood={flood} />
        <label className="city-toggle">
          <input type="checkbox" checked={nightMode} onChange={(event) => onNightModeChange(event.target.checked)} />
          Night mode
        </label>
        <TrafficPanel traffic={traffic} />
        {flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
      </div>
      <div>
        <BlocksPanel ward={fires.ward} index={index} wardText={wardText} onShow={onShow} />
        {usable && <MapHelp stacked={compact} />}
        <a className="il-link" href={`/?view=map&ward=${fires.wardId}`}>Ward map</a>
        <SourceCredits />
      </div>
    </>
  );
}
