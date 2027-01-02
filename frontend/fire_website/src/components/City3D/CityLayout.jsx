import { useEffect, useRef, useState } from 'react';
import HourStrip from './arrivals/HourStrip';
import HourControl from './hour/HourControl';
import ReachFigure, { ReachMissing } from './arrivals/ReachFigure';
import { streetName } from './arrivals/arrivals';
import BlockCard from './building/BlockCard';
import CityMenu from './CityMenu';
import MapFallback from './MapFallback';
import { isMoving } from './fade';
import { keepFocus } from './keepFocus';
import { groupId, questionsFor } from './questions';
import SourceCredits from './credits/SourceCredits';
import EnginesCard from './engines/EnginesCard';
import EssentialCard from './essentials/EssentialCard';
import WardFigure from './fires/WardFigure';
import YearStrip from './fires/YearStrip';
import FloodKey from './flood/FloodKey';
import { ZonesKey } from './flood/Zones';
import { MovingKey } from './moving/MovingPanel';
import Brand from '../glass/Brand';
import { useLiquidGlass } from '../glass/liquidGlass';
import { Icon } from '../glass/icons';
import SiteCard from './sites/SiteCard';
import BurntCard from './burnt/BurntCard';
import { BurntKey } from './burnt/BurntPanel';
import PlaceCard from './place/PlaceCard';
import WaterCard, { HydrantCard } from './water/WaterCard';
import RiskStrip, { RiskChoices } from './uk/RiskStrip';
import UkFigure from './uk/UkFigure';

const MENU = 'city-menu';

/**
 * The map fills the window. Two pieces of clear glass lie over it: a tall drop with the ward, its number and the
 * colours, and a long low one with the years. One button opens everything else. On a phone (`bar`) the questions and
 * that button are tabs along one edge, and the drop holds the choices of the low piece.
 */
export default function CityLayout({
  nightMode, onNightModeChange, compact, bar, pageScrolls, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, lost, onRetryStreets, basemapEnabled, pick,
  onClosePick, onMenuOpen, fires, onSelectWard, flood, zones, burnt, onShowBurnt, wardText, mapErrors, onShow, announcer,
  uk, inGlasgow, onSelectCouncil, onSelectArea, sites, onShowSite, centre, moving, hours, arrivals, findPlace,
  water, onShowWater, essentials, onShowEssential, engines, follow, onFollow, onBeginFire, onMiddleFire, onStartFire, onShowRegion,
}) {
  const [open, setOpen] = useState(false);
  /** Where the menu was opened, { id } of the question pressed on the first screen or null for its beginning. */
  const [asked, setAsked] = useState(null);
  useEffect(() => {
    if (asked?.id === null) panelsRef.current.scrollTop = 0;
    const heading = asked?.id && document.getElementById(groupId(asked.id))?.querySelector('h3');
    if (!heading) return;
    heading.scrollIntoView?.({ block: 'start' });
    heading.focus({ preventScroll: true });
  }, [asked, panelsRef]);
  useEffect(() => {
    if (open) onMenuOpen();
    else panelsRef.current.scrollTop = 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time it opens or closes, whatever the function is then
  }, [open]);
  const toggle = useRef(null);
  const drop = useRef(null);
  useLiquidGlass(drop, { id: 'city-drop-glass', rim: 26, strength: 13, blur: 7, edge: 1.6 });
  // On a phone the menu covers the map, so it closes when something in it is about to show there.
  const covering = open && compact;
  const reaching = usable && arrivals.on && (inGlasgow || Boolean(arrivals.city));
  const unreached = usable && arrivals.on && !inGlasgow && !arrivals.city && arrivals.status !== 'loading';
  const risk = uk.active && !reaching;
  const thenMap = (action, always = false) => action && ((...args) => {
    if (compact || always) {
      setOpen(false);
      toggle.current?.focus();
    }
    action(...args);
  });
  const showKeyPlaces = () => {
    if (!essentials.on && !water.on) [essentials, water].forEach((layer) => layer.setOn(true));
  };
  /** What the card of any place is told besides the place itself. */
  const about = (at) => ({
    uk, arrivals, sites, water, essentials, nightMode, onClose: onClosePick, onStartFire: engines.reaches(at) ? onStartFire : null,
    onShowSite, onShowWater, onShowEssential, onKeyPlaces: showKeyPlaces,
  });
  const cards = (
    <>
      {usable && engines.on && (
        <EnginesCard
          engines={engines} model={engines.model} reached={engines.reaches(centre)} hours={hours} showHours={!moving.on && !reaching} follow={follow} onFollow={onFollow}
          onBegin={onBeginFire} onMiddle={onMiddleFire} onFly={onShowRegion}
        />
      )}
      {pick?.kind === 'block' && <BlockCard block={pick.properties} look={pick.look} {...about(pick.look.at)} />}
      {pick?.kind === 'street' && <PlaceCard kind="street" title={streetName(arrivals, pick.properties)} place={pick.properties.at} {...about(pick.properties.at)} />}
      {pick?.kind === 'postcode' && <PlaceCard kind="postcode" title={pick.properties.name} place={pick.properties.at} {...about(pick.properties.at)} />}
      {pick?.kind === 'area' && <PlaceCard key={pick.properties.area} kind="area" place={pick.properties.at} {...about(pick.properties.at)} />}
      {pick?.kind === 'site' && <SiteCard site={pick.properties} sites={sites} onClose={onClosePick} onShow={onShowSite} />}
      {pick?.kind === 'essential' && <EssentialCard place={pick.properties} sites={sites} onClose={onClosePick} onShow={onShowSite} />}
      {pick?.kind === 'burnt' && <BurntCard ground={pick.properties} onClose={onClosePick} />}
      {pick?.kind === 'water' && <WaterCard water={pick.properties} access={water.access} onClose={onClosePick} onShow={onShowWater} />}
      {pick?.kind === 'hydrant' && <HydrantCard hydrant={pick.properties} onClose={onClosePick} />}
    </>
  );
  const brand = (
    <Brand inert={covering}>
      <h1 className="city-visually-hidden">Fire Sight: where fires are likely, what is there, and who comes, for any place in the UK</h1>
      {usable && !dataFailed && findPlace}
    </Brand>
  );
  const root = ['app-container city-view', nightMode && 'night-mode', bar && 'city-tabbed'].filter(Boolean).join(' ');
  const ask = (id) => {
    setOpen(true);
    setAsked({ id });
  };
  /** Each question shows its map. What is there has many layers, so it shows the most asked for and leaves the rest to the menu. */
  const showMapOf = (id) => {
    if (id === 'there') showKeyPlaces();
    else arrivals.setOn(id === 'comes');
  };
  const inView = (id) => id !== 'there' && arrivals.on === (id === 'comes');
  /** Fire risk and Engines each show their map. What is there has many layers, so its tab opens their list. */
  const tabs = bar && (
    <nav className="city-tabs" aria-label="For any place in the UK" inert={covering}>
      {questionsFor({ usable, inGlasgow }).map(({ id, short }) => (
        <button
          key={id} type="button" className="city-tab"
          {...(id === 'there' ? { 'aria-controls': MENU } : { 'aria-pressed': inView(id) })}
          onClick={() => {
            showMapOf(id);
            if (id === 'there') ask(id);
          }}
        >
          <Icon name={id} />{short}
        </button>
      ))}
    </nav>
  );

  if (dataFailed) {
    return (
      <div className={root}>
        <main className="city-failed">
          {brand}
          <div role="alert">
            <p>{dataFailedText}</p>
            <button type="button" className="city-button" onClick={onRetryData}>Retry</button>
          </div>
          <SourceCredits />
        </main>
        {announcer}
      </div>
    );
  }

  const credit = usable && (
    <p className="city-map-credit">
      © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
      {!compact && <>, © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a></>}
    </p>
  );
  // Words above the figures: a small screen has no height to spare, so there the drop spreads for any of them.
  const carded = Boolean(pick) || (usable && engines.on);
  const noted = carded || zones.drawn || burnt.on || notices.length > 0 || lost.length > 0 || unreached || !basemapEnabled
    || moving.on || engines.on || (inGlasgow && flood.status === 'error');
  /** On a small screen a card stands over the map and needs the row of the questions. They stay in the menu. */
  const asking = !bar && !(compact && carded);
  const wide = reaching || flood.scenario || moving.on || (compact && noted);
  const pieces = ['city-pieces', risk && !moving.on ? 'city-pieces-uk' : wide && 'city-pieces-wide', (wide || compact) && 'city-pieces-low', !reaching && !moving.far && isMoving({ moving: moving.mapState }) && 'city-pieces-quiet'].filter(Boolean).join(' ');
  const main = ['city-main', open && 'city-menu-open', !usable && 'city-no-map'].filter(Boolean).join(' ');

  return (
    <div className={root}>
      <main className={main}>
        <div className="city-map-area city-stage" inert={covering}>
          {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
          {mapElement}
          {!usable && <MapFallback reason={fallbackReason} fires={fires} nightMode={nightMode} onSelectWard={fires.selectWard} />}
          {usable && !hasMap && <p className="city-map-loading">Loading the map…</p>}
          {!compact && credit}
        </div>
        {brand}
        {asking && (
          <nav className="city-questions" aria-labelledby="city-questions-lead" inert={covering}>
            <div>
              <p id="city-questions-lead">For any place in the UK</p>
              {questionsFor({ usable, inGlasgow }).map(({ id, name }) => (
                <button
                  key={id} type="button" aria-controls={MENU} {...(id === 'there' ? {} : { 'aria-pressed': inView(id) })}
                  onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
                  onClick={() => {
                    showMapOf(id);
                    ask(id);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          </nav>
        )}
        {compact && credit}
        <section
          id="city-controls" ref={controlsRef} tabIndex={-1} inert={covering}
          aria-label={risk ? 'Risk of fire by area' : reaching ? 'How soon fire engines arrive' : 'Dwelling fires by year'}
          className={pieces}
        >
          <div ref={drop} className="city-glass city-drop">
            {/* Above the figures, so that the drop grows upwards and they stay where they are. */}
            <div className="city-notes">
              {compact && cards}
              {usable && inGlasgow && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
              {usable && burnt.on && !(compact && pick?.kind === 'burnt') && <BurntKey burnt={burnt} nightMode={nightMode} />}
              {usable && zones.drawn && <ZonesKey zones={zones} />}
              {usable && moving.on && <MovingKey moving={moving} hours={reaching ? null : hours} moment={hours} />}
              {unreached && <ReachMissing arrivals={arrivals} />}
              {!open && [moving.cars, moving.people].map(({ status, error }) => status === 'error' && <p key={error} role="status">{error} Try again from the menu.</p>)}
              {/* The map would show less than SEPA's and not say so, with the menu closed. */}
              {!open && inGlasgow && flood.scenario && mapErrors.has(flood.mapState.sourceId) && (
                <p role="status">Some flood areas could not load, so the map may show less than SEPA&apos;s. Try again from the menu.</p>
              )}
              {!open && inGlasgow && flood.status === 'error' && <p role="status">The flood map could not load. Try again from the menu.</p>}
              {uk.active && [uk.status, uk.areasFailed && 'error'].includes('error') && (
                <p className="city-notice" role="status">
                  <span>{uk.status === 'error' ? uk.error : 'Some areas could not load.'}</span>
                  <button type="button" className="city-button" aria-label="Retry risk scores" onClick={uk.status === 'error' ? uk.retry : uk.retryAreas}>Retry</button>
                </p>
              )}
              {lost.map(({ name, text, retry }) => (
                <p key={name} className="city-notice" role="status">
                  <span>{text}</span>
                  <button
                    type="button" className="city-button" aria-label={`Retry ${name}`}
                    onClick={(event) => {
                      keepFocus(event.currentTarget, 'main', '#city-controls');
                      retry();
                    }}
                  >
                    Retry
                  </button>
                </p>
              ))}
              {!basemapEnabled && <p role="status">Streets and names are switched off for this deployment.</p>}
              {notices.map(([id, text]) => (
                <p key={id} className="city-notice" role="status">
                  <span>{text}</span>
                  {id === 'openmaptiles' && hasMap && (
                    <button type="button" className="city-button" aria-label="Retry streets" onClick={onRetryStreets}>Retry</button>
                  )}
                </p>
              ))}
            </div>
            {risk ? <UkFigure uk={uk} nightMode={nightMode} onSelectCouncil={onSelectCouncil} choices={bar && <RiskChoices uk={uk} inGlasgow={inGlasgow} />} />
              : reaching ? <ReachFigure arrivals={arrivals} nightMode={nightMode} dense={bar} />
                : <WardFigure fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />}
            {bar && reaching && <HourControl hours={hours} dense />}
          </div>
          {risk ? !bar && <RiskStrip uk={uk} inGlasgow={inGlasgow} /> : reaching ? !bar && <HourStrip hours={hours} /> : <YearStrip fires={fires} onFurther={usable ? () => uk.showInGlasgow(true, 5) : null} />}
        </section>
        {tabs}
        <button
          ref={toggle} type="button" className={`city-menu-button${bar && !open ? ' city-tab' : ''}`} aria-expanded={open} aria-controls={MENU}
          onClick={() => {
            setOpen(!open);
            if (!open) setAsked({ id: null });
          }}
        >
          <Icon name={open ? 'close' : 'menu'} />{open ? 'Close' : 'Menu'}
        </button>
        <aside
          className="city-panels" aria-label="Map details"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !open || event.target.closest('.city-pick')) return;
            setOpen(false);
            toggle.current?.focus();
          }}
        >
          {open && <h2 className="city-menu-title">Menu</h2>}
          <div ref={panelsRef} className="city-panels-scroll">
            {!compact && cards}
            <CityMenu
              open={open} id={MENU} usable={usable} pageScrolls={pageScrolls} places={places} hasMap={hasMap} onFly={thenMap(onFly)}
              flood={flood} zones={zones} burnt={burnt} onShowBurnt={thenMap(onShowBurnt)} wardText={wardText} mapErrors={mapErrors} onShow={thenMap(onShow)}
              nightMode={nightMode} onNightModeChange={onNightModeChange} fires={fires} onSelectWard={thenMap(onSelectWard)}
              uk={uk} inGlasgow={inGlasgow} onSelectArea={thenMap(onSelectArea)}
              sites={sites} onShowSite={thenMap(onShowSite)} centre={centre} moving={moving}
              arrivals={arrivals} hours={hours}
              water={water} onShowWater={thenMap(onShowWater)}
              essentials={essentials} onShowEssential={thenMap(onShowEssential)}
              engines={engines} onBeginFire={thenMap(onBeginFire, true)}
            />
          </div>
        </aside>
      </main>
      {announcer}
    </div>
  );
}
