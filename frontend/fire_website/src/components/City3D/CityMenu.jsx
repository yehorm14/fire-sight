import { ReachToggle, StreetSearch } from './arrivals/ArrivalsPanel';
import RiskyHours from './arrivals/RiskyHours';
import { BurntList, BurntToggle } from './burnt/BurntPanel';
import MapHelp from './MapHelp';
import PlaceMenu from './PlaceMenu';
import SourceCredits from './credits/SourceCredits';
import WardTable from './fires/WardTable';
import { EnginesSwitch } from './engines/EnginesCard';
import { EssentialsToggle } from './essentials/EssentialsPanel';
import { FloodChoices, FloodDetail } from './flood/FloodPanel';
import { ZonesToggle } from './flood/Zones';
import { MovingToggle } from './moving/MovingPanel';
import NightToggle from '../glass/NightToggle';
import NearestPlaces from './NearestPlaces';
import { SitesToggle } from './sites/SitesPanel';
import UkDetails from './uk/UkDetails';
import { WaterToggle } from './water/WaterPanel';
import WardEvidence from './ward/WardEvidence';

/**
 * Everything that waits until asked for, under the question it answers (ADR-017), and then what only changes how the map looks.
 * Stays in the page when closed, since the map's keyboard help is in it.
 */
export default function CityMenu({
  open, id, usable, places, hasMap, onFly, flood, zones, burnt, onShowBurnt, wardText, mapErrors, onShow, nightMode, onNightModeChange,
  fires, onSelectWard, pageScrolls, uk, inGlasgow, onSelectArea, sites, onShowSite, centre, moving, arrivals, hours, onOpenStreets, onShowStreet, streets, areaNameAt,
  water, onShowWater, essentials, onShowEssential, engines, onBeginFire,
}) {
  return (
    <div id={id} className="city-menu" hidden={!open}>
      {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
      <div className="city-group">
        <h3>Where are fires likely?</h3>
        {inGlasgow && usable && (
          <label className="city-toggle">
            <input type="checkbox" checked={uk.active} onChange={(event) => uk.showInGlasgow(event.target.checked)} />
            Risk by small area
          </label>
        )}
        {usable && (burnt.on || !inGlasgow) && <BurntToggle burnt={burnt} />}
        {uk.active && <UkDetails uk={uk} nightMode={nightMode} onSelectArea={onSelectArea} />}
        {!uk.active && fires.ward && fires.year && <WardEvidence ward={fires.ward} year={fires.year} />}
        {!uk.active && fires.ward && fires.year && <WardTable fires={fires} nightMode={nightMode} onSelect={onSelectWard} />}
        <RiskyHours hours={hours} nation={uk.active ? uk.council?.nation : undefined} />
        {burnt.on && <BurntList burnt={burnt} onShow={onShowBurnt} />}
      </div>
      {(usable || inGlasgow) && (
        <div className="city-group">
          <h3>What is there?</h3>
          {usable && <EssentialsToggle essentials={essentials} />}
          {usable && <WaterToggle water={water} />}
          {inGlasgow && <FloodChoices flood={flood} />}
          {inGlasgow && flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
          {!inGlasgow && usable && <ZonesToggle zones={zones} />}
          <NearestPlaces
            sites={sites} water={water} essentials={essentials} centre={centre}
            onShowSite={onShowSite} onShowWater={onShowWater} onShowEssential={onShowEssential}
          />
        </div>
      )}
      {usable && (
        <div className="city-group">
          <h3>Who comes, and how fast?</h3>
          <EnginesSwitch engines={engines} disabled={!hasMap} onBegin={onBeginFire} />
          <ReachToggle arrivals={arrivals} shown={inGlasgow || Boolean(arrivals.city)} />
          <SitesToggle sites={sites} />
          <StreetSearch streets={streets} areaNameAt={areaNameAt} onOpen={onOpenStreets} onShow={onShowStreet} />
        </div>
      )}
      <div className="city-group">
        <h3>The map</h3>
        {usable && <MovingToggle moving={moving} />}
        <NightToggle nightMode={nightMode} onChange={onNightModeChange} />
        {usable && <MapHelp pageScrolls={pageScrolls} />}
      </div>
      <SourceCredits />
    </div>
  );
}
