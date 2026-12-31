import { ReachToggle, StreetSearch } from './arrivals/ArrivalsPanel';
import RiskyHours from './arrivals/RiskyHours';
import BlocksPanel from './BlocksPanel';
import { BurntList, BurntToggle } from './burnt/BurntPanel';
import MapHelp from './MapHelp';
import PlaceMenu from './PlaceMenu';
import SourceCredits from './credits/SourceCredits';
import WardTable from './fires/WardTable';
import { EnginesSwitch } from './engines/EnginesCard';
import { EssentialsToggle } from './essentials/EssentialsPanel';
import { FloodChoices, FloodDetail } from './flood/FloodPanel';
import { ZonesToggle } from './flood/Zones';
import { MovingToggles } from './moving/MovingPanel';
import NightToggle from '../glass/NightToggle';
import NearestPlaces from './NearestPlaces';
import { SitesToggle } from './sites/SitesPanel';
import UkDetails from './uk/UkDetails';
import { WarningsList, WarningsToggle } from './warnings/WarningsPanel';
import { WaterToggle } from './water/WaterPanel';
import WardEvidence from './ward/WardEvidence';

/** Everything that waits until asked for. Stays in the page when closed, since the map's keyboard help is in it. */
export default function CityMenu({
  open, id, usable, places, hasMap, onFly, flood, zones, warnings, onShowWarning, burnt, onShowBurnt, wardText, mapErrors, onShow, nightMode, onNightModeChange,
  fires, onSelectWard, pageScrolls, uk, inGlasgow, onSelectArea, sites, onShowSite, centre, moving, arrivals, hours, onOpenStreets, onShowStreet, streets, areaNameAt,
  water, onShowWater, essentials, onShowEssential, engines, onBeginFire,
}) {
  return (
    <div id={id} className="city-menu" hidden={!open}>
      {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
      {usable && (
        <div className="city-group">
          <h3>Fire engines</h3>
          <EnginesSwitch engines={engines} disabled={!hasMap} onBegin={onBeginFire} />
          <ReachToggle arrivals={arrivals} shown={inGlasgow || Boolean(arrivals.city)} />
          <SitesToggle sites={sites} />
          <WaterToggle water={water} />
        </div>
      )}
      {usable && (
        <div className="city-group">
          <h3>Streets and places</h3>
          <MovingToggles moving={moving} />
          <EssentialsToggle essentials={essentials} />
        </div>
      )}
      {(usable || inGlasgow) && (
        <div className="city-group">
          <h3>{inGlasgow ? 'Floods' : 'Floods and burnt ground'}</h3>
          {inGlasgow && <FloodChoices flood={flood} />}
          {inGlasgow && flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
          {!inGlasgow && usable && <ZonesToggle zones={zones} />}
          {usable && (warnings.on || !inGlasgow) && <WarningsToggle warnings={warnings} />}
          {usable && (burnt.on || !inGlasgow) && <BurntToggle burnt={burnt} />}
        </div>
      )}
      <div className="city-group">
        <h3>The map</h3>
        {inGlasgow && usable && (
          <label className="city-toggle">
            <input type="checkbox" checked={uk.active} onChange={(event) => uk.showInGlasgow(event.target.checked)} />
            Risk by small area
          </label>
        )}
        <NightToggle nightMode={nightMode} onChange={onNightModeChange} />
      </div>
      <div className="city-group">
        <h3>Find out more</h3>
        {usable && <StreetSearch streets={streets} areaNameAt={areaNameAt} onOpen={onOpenStreets} onShow={onShowStreet} />}
        <RiskyHours hours={hours} nation={uk.active ? uk.council?.nation : undefined} />
        {uk.active && <UkDetails uk={uk} nightMode={nightMode} onSelectArea={onSelectArea} />}
        {!uk.active && fires.ward && fires.year && <WardEvidence ward={fires.ward} year={fires.year} />}
        {!uk.active && fires.ward && fires.year && <WardTable fires={fires} nightMode={nightMode} onSelect={onSelectWard} />}
        {inGlasgow && <BlocksPanel ward={fires.ward} wardText={wardText} onShow={onShow} />}
        {warnings.on && <WarningsList warnings={warnings} onShow={onShowWarning} />}
        {burnt.on && <BurntList burnt={burnt} onShow={onShowBurnt} />}
        <NearestPlaces
          sites={sites} water={water} essentials={essentials} centre={centre}
          onShowSite={onShowSite} onShowWater={onShowWater} onShowEssential={onShowEssential}
        />
        {usable && <MapHelp pageScrolls={pageScrolls} />}
      </div>
      <SourceCredits />
    </div>
  );
}
