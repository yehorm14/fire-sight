import { useRef, useState } from 'react';
import BlockCard from '../../BlockCard';
import MapFallback from '../../MapFallback';
import SourceCredits from '../../credits/SourceCredits';
import FloodKey from '../../flood/FloodKey';
import DetectorCard from '../../traffic/DetectorCard';
import Fires from './Fires';
import Menu from './Menu';
import { Flame, Icon } from './icons';
import './floating.css';

const MENU = 'fl-menu';

/** The map fills the window. One card says what it shows, and one button opens everything else. */
export default function Design({
  nightMode, onNightModeChange, compact, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, onRetryStreets, basemapEnabled, pick, detector,
  onClosePick, fires, onSelectWard, flood, traffic, wardText, index, mapErrors, onShow, announcer,
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef(null);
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
    <header className="fl-brand">
      <a href="/" aria-label="Fire Sight overview"><Flame />Fire Sight</a>
      <h1 className="city-visually-hidden">Glasgow in 3D</h1>
    </header>
  );
  const root = `app-container city-view design-floating${nightMode ? ' night-mode' : ''}`;

  if (dataFailed) {
    return (
      <div className={root}>
        <main className="fl-failed">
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

  return (
    <div className={root}>
      <main className={`fl-main${open ? ' fl-open' : ''}${usable && flood.scenario ? ' fl-flooded' : ''}`}>
        <div className="city-map-area fl-map" inert={covering}>
          {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
          {mapElement}
          {!usable && <MapFallback reason={fallbackReason} wardId={fires.wardId} />}
          {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
          {usable && (
            <p className="city-map-credit">
              © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
              {!compact && <>, © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a></>}
            </p>
          )}
        </div>
        <div className="fl-dock" inert={covering}>
          {brand}
          <section id="city-controls" ref={controlsRef} tabIndex={-1} className="fl-card" aria-label="Dwelling fires by year">
            {compact && cards}
            <Fires fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />
            {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
            {usable && traffic.data && <p className="fl-traffic-key"><span aria-hidden="true" />Live traffic: bigger circles, higher flow</p>}
            {!open && traffic.status === 'error' && <p className="fl-notice" role="status">Live traffic could not load. Try again from the menu.</p>}
            {!basemapEnabled && <p className="fl-notice" role="status">Streets and names are switched off for this deployment.</p>}
            {notices.map(([id, text]) => (
              <p key={id} className="fl-notice" role="status">
                <span>{text}</span>
                {id === 'openmaptiles' && hasMap && (
                  <button type="button" className="city-button" aria-label="Retry streets" onClick={onRetryStreets}>Retry</button>
                )}
              </p>
            ))}
          </section>
        </div>
        <button
          ref={toggle} type="button" className="fl-toggle" aria-expanded={open} aria-controls={MENU}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? 'close' : 'menu'} />{open ? 'Close' : 'Menu'}
        </button>
        <aside
          ref={panelsRef} className="fl-side" aria-label="Map details"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !open || event.target.closest('.city-pick')) return;
            setOpen(false);
            toggle.current?.focus();
          }}
        >
          {open && <h2 className="fl-menu-title">Menu</h2>}
          {!compact && cards}
          <Menu
            open={open} id={MENU} usable={usable} compact={compact} places={places} hasMap={hasMap} onFly={thenMap(onFly)}
            flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={thenMap(onShow)} traffic={traffic}
            nightMode={nightMode} onNightModeChange={onNightModeChange} fires={fires} onSelectWard={thenMap(onSelectWard)}
            index={index}
          />
        </aside>
      </main>
      {announcer}
    </div>
  );
}
