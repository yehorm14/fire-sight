import BlocksPanel from './BlocksPanel';
import MapHelp from './MapHelp';
import PlaceMenu from './PlaceMenu';
import SourceCredits from './credits/SourceCredits';
import WardTable from './fires/WardTable';
import { FloodChoices, FloodDetail } from './flood/FloodPanel';
import NightToggle from '../glass/NightToggle';
import TrafficPanel from './traffic/TrafficPanel';
import WardEvidence from './ward/WardEvidence';

/** Everything that waits until asked for. Stays in the page when closed, since the map's keyboard help is in it. */
export default function CityMenu({
  open, id, usable, places, hasMap, onFly, flood, wardText, mapErrors, onShow, traffic, nightMode, onNightModeChange,
  fires, onSelectWard, index, pageScrolls,
}) {
  return (
    <div id={id} className="city-menu" hidden={!open}>
      {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
      <div className="city-group">
        <FloodChoices flood={flood} />
        <NightToggle nightMode={nightMode} onChange={onNightModeChange} />
        <TrafficPanel traffic={traffic} />
      </div>
      {flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
      <div className="city-group">
        {fires.ward && fires.year && <WardEvidence ward={fires.ward} year={fires.year} />}
        {fires.ward && fires.year && <WardTable fires={fires} nightMode={nightMode} onSelect={onSelectWard} />}
        <BlocksPanel ward={fires.ward} index={index} wardText={wardText} onShow={onShow} />
        {usable && <MapHelp pageScrolls={pageScrolls} />}
      </div>
      <SourceCredits />
    </div>
  );
}
