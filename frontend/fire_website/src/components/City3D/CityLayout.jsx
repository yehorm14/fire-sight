import { useRef, useState } from 'react';
import FireSightMark from '../FireSightMark';
import BlockCard from './BlockCard';
import CityMenu from './CityMenu';
import MapFallback from './MapFallback';
import SourceCredits from './credits/SourceCredits';
import WardFigure from './fires/WardFigure';
import YearStrip from './fires/YearStrip';
import FloodKey from './flood/FloodKey';
import { useLiquidGlass } from './glass/liquidGlass';
import { Icon } from './icons';
import DetectorCard from './traffic/DetectorCard';

const MENU = 'city-menu';

/**
 * The map fills the window. Two pieces of clear glass lie over it: a tall drop with the ward, its number and the
 * colours, and a long low one with the years. One button opens everything else.
 */
export default function CityLayout({
  nightMode, onNightModeChange, compact, pageScrolls, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, onRetryStreets, basemapEnabled, pick, detector,
  onClosePick, fires, onSelectWard, flood, traffic, wardText, index, mapErrors, onShow, announcer,
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef(null);
  const drop = useRef(null);
  useLiquidGlass(drop, { id: 'city-drop-glass', rim: 26, strength: 13, blur: 7, edge: 1.6 });
  // On a phone the menu covers the map, so it closes when something in it is about to show there.
  const covering = open && compact;
  const thenMap = (action) => action && ((...args) => {
    if (compact) {
      setOpen(false);
      toggle.current?.focus();
    }
    action(...args);
  });
  const cards = (
    <>
      {pick?.kind === 'block' && <BlockCard block={pick.properties} onClose={onClosePick} />}
      {detector && <DetectorCard detector={detector.properties} onClose={onClosePick} />}
    </>
  );
  const brand = (
    <header className="city-brand" inert={covering}>
      <a href="/" aria-label="Fire Sight overview"><FireSightMark />Fire Sight</a>
      <h1 className="city-visually-hidden">Glasgow in 3D</h1>
    </header>
  );
  const root = `app-container city-view${nightMode ? ' night-mode' : ''}`;

  if (dataFailed) {
    return (
      <div className={root}>
        <main className="city-failed">
          {brand}
          <div role="alert">
            <p>{dataFailedText}</p>
            <button type="button" className="city-button" onClick={onRetryData}>Retry</button>
            <a href={`/?view=map&ward=${fires.wardId}`}>Open the ward map</a>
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
  const noted = pick?.kind === 'block' || detector || notices.length > 0 || !basemapEnabled
    || traffic.data || [traffic.status, flood.status].includes('error');
  const wide = flood.scenario || (compact && noted);
  const main = ['city-main', open && 'city-menu-open', !usable && 'city-no-map'].filter(Boolean).join(' ');

  return (
    <div className={root}>
      <main className={main}>
        <div className="city-map-area city-stage" inert={covering}>
          {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
          {mapElement}
          {!usable && <MapFallback reason={fallbackReason} wardId={fires.wardId} />}
          {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
          {!compact && credit}
        </div>
        {brand}
        {compact && credit}
        <section
          id="city-controls" ref={controlsRef} tabIndex={-1} inert={covering} aria-label="Dwelling fires by year"
          className={`city-pieces${wide ? ' city-pieces-wide' : ''}`}
        >
          <div ref={drop} className="city-glass city-drop">
            {/* Above the figures, so that the drop grows upwards and they stay where they are. */}
            <div className="city-notes">
              {compact && cards}
              {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
              {usable && traffic.data && <p className="city-traffic-key"><span aria-hidden="true" />Live traffic: bigger circles, higher flow</p>}
              {!open && traffic.status === 'error' && <p role="status">Live traffic could not load. Try again from the menu.</p>}
              {/* The map would show less than SEPA's and not say so, with the menu closed. */}
              {!open && flood.scenario && mapErrors.has(flood.mapState.sourceId) && (
                <p role="status">Some flood areas could not load, so the map may show less than SEPA&apos;s. Try again from the menu.</p>
              )}
              {!open && flood.status === 'error' && <p role="status">The flood map could not load. Try again from the menu.</p>}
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
            <WardFigure fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />
          </div>
          <YearStrip fires={fires} />
        </section>
        <button
          ref={toggle} type="button" className="city-menu-button" aria-expanded={open} aria-controls={MENU}
          onClick={() => setOpen(!open)}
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
              flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={thenMap(onShow)} traffic={traffic}
              nightMode={nightMode} onNightModeChange={onNightModeChange} fires={fires} onSelectWard={thenMap(onSelectWard)}
              index={index}
            />
          </div>
        </aside>
      </main>
      {announcer}
    </div>
  );
}
