import { ReachToggle } from './arrivals/ArrivalsPanel';
import RiskyHours from './arrivals/RiskyHours';
import { BurntList, BurntToggle } from './burnt/BurntPanel';
import MapHelp from './MapHelp';
import PlaceMenu from './PlaceMenu';
import { QUESTIONS, groupId, questionsFor } from './questions';
import SourceCredits from './credits/SourceCredits';
import WardTable from './fires/WardTable';
import { EnginesSwitch } from './engines/EnginesCard';
import { KeyPlacesToggle } from './essentials/KeyPlaces';
import { FloodChoices, FloodDetail } from './flood/FloodPanel';
import { ZonesToggle } from './flood/Zones';
import { MovingToggle } from './moving/MovingPanel';
import NightToggle from '../glass/NightToggle';
import NearestPlaces from './NearestPlaces';
import { SitesToggle } from './sites/SitesPanel';
import UkDetails from './uk/UkDetails';
import WardEvidence from './ward/WardEvidence';

/** What answers one question, under a heading that can take the keyboard when the question is pressed on the first screen. */
function Question({ id, children }) {
  return (
    <div className="city-group" id={groupId(id)}>
      <h3 tabIndex={-1}>{QUESTIONS.find((question) => question.id === id).name}</h3>
      {children}
    </div>
  );
}

/**
 * Everything that waits until asked for, under the question it answers (ADR-017), and then what only changes how the map looks.
 * Stays in the page when closed, since the map's keyboard help is in it.
 */
export default function CityMenu({
  open, id, usable, places, hasMap, onFly, flood, zones, burnt, onShowBurnt, wardText, mapErrors, onShow, nightMode, onNightModeChange,
  fires, onSelectWard, pageScrolls, uk, inGlasgow, onSelectArea, sites, onShowSite, centre, moving, arrivals, hours,
  water, onShowWater, essentials, onShowEssential, engines, onBeginFire,
}) {
  const asked = questionsFor({ usable, inGlasgow }).map((question) => question.id);
  return (
    <div id={id} className="city-menu" hidden={!open}>
      {usable && <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />}
      <Question id="likely">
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
        <RiskyHours hours={hours} nation={uk.active ? uk.council?.nation ?? null : undefined} />
        <p className="city-record"><a href="/predictions/">Did past predictions hold up?</a></p>
        {burnt.on && <BurntList burnt={burnt} onShow={onShowBurnt} />}
      </Question>
      {asked.includes('there') && (
        <Question id="there">
          {usable && <KeyPlacesToggle essentials={essentials} water={water} />}
          {inGlasgow && <FloodChoices flood={flood} />}
          {inGlasgow && flood.scenario && <FloodDetail flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />}
          {!inGlasgow && usable && <ZonesToggle zones={zones} />}
          <NearestPlaces
            sites={sites} water={water} essentials={essentials} centre={centre} far={uk.whole}
            onShowSite={onShowSite} onShowWater={onShowWater} onShowEssential={onShowEssential}
          />
        </Question>
      )}
      {asked.includes('comes') && (
        <Question id="comes">
          <EnginesSwitch engines={engines} disabled={!hasMap} onBegin={onBeginFire} />
          <ReachToggle arrivals={arrivals} shown={inGlasgow || Boolean(arrivals.city)} />
          <SitesToggle sites={sites} />
        </Question>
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
