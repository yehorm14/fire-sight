import { useState } from 'react';
import BlockCard from '../../BlockCard';
import MapFallback from '../../MapFallback';
import SourceCredits from '../../credits/SourceCredits';
import FloodKey from '../../flood/FloodKey';
import DetectorCard from '../../traffic/DetectorCard';
import Island, { Brand } from './Island';
import Years, { ForecastNote, Key, Play } from './Years';
import './island.css';

/** The map fills the window. One piece of glass at its top says what it shows, and the years stand on its bottom edge. */
export default function Design({
  nightMode, onNightModeChange, compact, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, onRetryStreets, basemapEnabled, pick, detector,
  onClosePick, fires, onSelectWard, flood, traffic, wardText, index, mapErrors, onShow, announcer,
}) {
  // 'wards', 'menu' or null: the glass holds one at a time.
  const [open, setOpen] = useState(null);
  // The focus goes back to the button that opened it.
  const close = () => {
    document.querySelector('.il-cap [aria-expanded="true"]')?.focus();
    setOpen(null);
  };
  // On a small screen the open glass covers the rest.
  const covered = Boolean(open) && compact;
  const root = `app-container city-view design-island${nightMode ? ' night-mode' : ''}`;

  if (dataFailed) {
    return (
      <div className={root}>
        <main className="il-failed">
          <Brand />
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
      <main
        className={`il-main${usable ? '' : ' il-no-map'}`}
        onPointerDown={(event) => {
          if (open && !event.target.closest('.il-island, .il-years')) close();
        }}
      >
        <div className="il-stage">
          <Island
            open={open} onOpen={setOpen} onClose={close} fires={fires} nightMode={nightMode} onNightModeChange={onNightModeChange}
            onSelectWard={onSelectWard} usable={usable} compact={compact} places={places} hasMap={hasMap} onFly={onFly}
            flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} traffic={traffic} index={index}
          />
        </div>
        <div className="city-map-area il-map" inert={covered}>
          {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
          {mapElement}
          {!usable && <MapFallback reason={fallbackReason} wardId={fires.wardId} />}
          {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
        </div>
        <div ref={panelsRef} className="il-notes" inert={covered}>
          {pick?.kind === 'block' && <BlockCard block={pick.properties} onClose={onClosePick} />}
          {detector && <DetectorCard detector={detector.properties} onClose={onClosePick} />}
          {!basemapEnabled && <p role="status">Streets and names are switched off for this deployment.</p>}
          {notices.map(([id, text]) => (
            <p key={id} className="il-notice" role="status">
              <span>{text}</span>
              {id === 'openmaptiles' && hasMap && (
                <button type="button" className="city-button" aria-label="Retry streets" onClick={onRetryStreets}>Retry</button>
              )}
            </p>
          ))}
          {!open && traffic.status === 'error' && <p role="status">Live traffic could not load. Try again from the menu.</p>}
          {usable && traffic.data && <p className="il-traffic-key"><span aria-hidden="true" />Live traffic: bigger circles, higher flow</p>}
          {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
          <ForecastNote year={fires.year} />
        </div>
        <section
          id="city-controls" ref={controlsRef} tabIndex={-1} className="il-years" aria-label="Dwelling fires by year"
          inert={covered}
        >
          <Play fires={fires} />
          <div className="il-legend">
            {usable && (
              <p className="city-map-credit">
                © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
                {!compact && <>, © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a></>}
              </p>
            )}
            {fires.ward && fires.year && <Key fires={fires} nightMode={nightMode} />}
          </div>
          <Years fires={fires} />
        </section>
      </main>
      {announcer}
    </div>
  );
}
