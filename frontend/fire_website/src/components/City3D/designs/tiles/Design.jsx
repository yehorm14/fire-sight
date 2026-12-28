import { useRef, useState } from 'react';
import BlockCard from '../../BlockCard';
import MapFallback from '../../MapFallback';
import SourceCredits from '../../credits/SourceCredits';
import FloodKey from '../../flood/FloodKey';
import DetectorCard from '../../traffic/DetectorCard';
import Fires from './Fires';
import Menu from './Menu';
import { Mark } from './icons';
import './tiles.css';

const MENU = 'ts-menu';

/** The map fills the window. A few flat tiles say what it shows, and Menu opens more tiles of the same grid. */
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
    <>
      <a href="/" aria-label="Fire Sight overview"><Mark />Fire Sight</a>
      <h1 className="city-visually-hidden">Glasgow in 3D</h1>
    </>
  );
  const root = `app-container city-view design-tiles${nightMode ? ' night-mode' : ''}`;

  if (dataFailed) {
    return (
      <div className={root}>
        <main className="ts-failed">
          <header className="ts-head">{brand}</header>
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
      <main className={`ts-main${open ? ' ts-open' : ''}${usable && flood.scenario ? ' ts-flooded' : ''}`}>
        <header className="ts-head">
          {brand}
          <button ref={toggle} type="button" aria-expanded={open} aria-controls={MENU} onClick={() => setOpen(!open)}>
            {open ? 'Close' : 'Menu'}
          </button>
        </header>
        <aside
          ref={panelsRef} className="ts-side" aria-label="Map details"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !open || event.target.closest('.city-pick')) return;
            setOpen(false);
            toggle.current?.focus();
          }}
        >
          {!compact && cards}
          <Menu
            open={open} id={MENU} usable={usable} compact={compact} places={places} hasMap={hasMap} onFly={thenMap(onFly)}
            flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={thenMap(onShow)} traffic={traffic}
            nightMode={nightMode} onNightModeChange={onNightModeChange} fires={fires} onSelectWard={thenMap(onSelectWard)}
            index={index}
          />
        </aside>
        <div className="city-map-area ts-map" inert={covering}>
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
        <section
          id="city-controls" ref={controlsRef} tabIndex={-1} className="ts-tiles" aria-label="Dwelling fires by year" inert={covering}
        >
          {compact && cards}
          <Fires fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />
          {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
          {usable && traffic.data && <p className="ts-note ts-traffic-key"><span aria-hidden="true" />Live traffic: bigger circles, higher flow</p>}
          {!open && traffic.status === 'error' && <p className="ts-note" role="status">Live traffic could not load. Try again from the menu.</p>}
          {!basemapEnabled && <p className="ts-note" role="status">Streets and names are switched off for this deployment.</p>}
          {notices.map(([id, text]) => (
            <p key={id} className="ts-note" role="status">
              <span>{text}</span>
              {id === 'openmaptiles' && hasMap && (
                <button type="button" className="city-button" aria-label="Retry streets" onClick={onRetryStreets}>Retry</button>
              )}
            </p>
          ))}
        </section>
      </main>
      {announcer}
    </div>
  );
}
