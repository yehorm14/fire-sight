import BlocksPanel from './BlocksPanel';
import MapHelp from './MapHelp';
import PlaceMenu from './PlaceMenu';
import SourceCredits from './credits/SourceCredits';
import WardTable from './fires/WardTable';
import { FloodChoices, FloodDetail } from './flood/FloodPanel';
import NightToggle from '../glass/NightToggle';
import { NearestStations, SitesToggle } from './sites/SitesPanel';
import TrafficPanel from './traffic/TrafficPanel';
import UkDetails from './uk/UkDetails';
import { NearestWater, WaterToggle } from './water/WaterPanel';
import WardEvidence from './ward/WardEvidence';

/** Everything that waits until asked for. Stays in the page when closed, since the map's keyboard help is in it. */
export default function CityMenu({
  open, id, usable, places, hasMap, onFly, flood, wardText, mapErrors, onShow, traffic, nightMode, onNightModeChange,
  fires, onSelectWard, pageScrolls, uk, inGlasgow, onSelectArea, sites, onShowSite, centre, water, onShowWater,
}) {
  return (
    <div id={id} className="city-menu" hidden={!open}>
      {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
      <div className="city-group">
        {inGlasgow && <FloodChoices flood={flood} />}
        {usable && <SitesToggle sites={sites} />}
        {usable && <WaterToggle water={water} />}
        <NightToggle nightMode={nightMode} onChange={onNightModeChange} />
        {inGlasgow && <TrafficPanel traffic={traffic} />}
        {inGlasgow && usable && (
          <label className="city-toggle">
            <input type="checkbox" checked={uk.active} onChange={(event) => uk.showInGlasgow(event.target.checked)} />
            Risk by small area
          </label>
        )}
      </div>
      {inGlasgow && flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
      <div className="city-group">
        {uk.active && <UkDetails uk={uk} nightMode={nightMode} onSelectArea={onSelectArea} />}
        {!uk.active && fires.ward && fires.year && <WardEvidence ward={fires.ward} year={fires.year} />}
        {!uk.active && fires.ward && fires.year && <WardTable fires={fires} nightMode={nightMode} onSelect={onSelectWard} />}
        {inGlasgow && <BlocksPanel ward={fires.ward} wardText={wardText} onShow={onShow} />}
        {sites.on && <NearestStations sites={sites} centre={centre} onShow={onShowSite} />}
        {water.on && <NearestWater water={water} centre={centre} onShow={onShowWater} />}
        {usable && <MapHelp pageScrolls={pageScrolls} />}
      </div>
      <SourceCredits />
    </div>
  );
}
