import { useRef, useState } from 'react';
import BlockCard from '../../BlockCard';
import MapFallback from '../../MapFallback';
import SourceCredits from '../../credits/SourceCredits';
import FloodKey from '../../flood/FloodKey';
import DetectorCard from '../../traffic/DetectorCard';
import Fires from './Fires';
import Menu from './Menu';
import Wordmark from './Wordmark';
import './pine.css';

const MENU = 'pi-menu';

/** The map fills the window beside one tall green panel of type. One word on it opens everything else. */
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
    <header className="pi-brand" inert={covering}>
      <a href="/" aria-label="Fire Sight overview"><Wordmark /></a>
      <h1 className="city-visually-hidden">Glasgow in 3D</h1>
    </header>
  );
  const root = `app-container city-view design-pine${nightMode ? ' night-mode' : ''}`;

  if (dataFailed) {
    return (
      <div className={root}>
        <main className="pi-failed">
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
      <main className={`pi-main${open ? ' pi-open' : ''}${usable && flood.scenario ? ' pi-flooded' : ''}`}>
        {brand}
        <div className="city-map-area pi-map" inert={covering}>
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
        {/* What else the map is showing just now. Empty, and unseen, most of the time. */}
        <div className="pi-notes" inert={covering}>
          {compact && cards}
          {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
          {usable && traffic.data && <p className="pi-traffic-key"><span aria-hidden="true" />Live traffic: bigger circles, higher flow</p>}
          {!open && traffic.status === 'error' && <p role="status">Live traffic could not load. Try again from the menu.</p>}
          {!basemapEnabled && <p role="status">Streets and names are switched off for this deployment.</p>}
          {notices.map(([id, text]) => (
            <p key={id} className="pi-notice" role="status">
              <span>{text}</span>
              {id === 'openmaptiles' && hasMap && (
                <button type="button" className="city-button" aria-label="Retry streets" onClick={onRetryStreets}>Retry</button>
              )}
            </p>
          ))}
        </div>
        <section
          id="city-controls" ref={controlsRef} tabIndex={-1} className="pi-panel" aria-label="Dwelling fires by year"
          inert={covering}
        >
          <Fires fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />
        </section>
        <button
          ref={toggle} type="button" className="pi-toggle" aria-expanded={open} aria-controls={MENU}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Close' : 'Menu'}
        </button>
        <aside
          ref={panelsRef} className="pi-side" aria-label="Map details"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !open || event.target.closest('.city-pick')) return;
            setOpen(false);
            toggle.current?.focus();
          }}
        >
          {covering && <h2 className="pi-menu-title">Menu</h2>}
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
