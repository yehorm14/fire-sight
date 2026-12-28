import { useEffect, useRef, useState } from 'react';
import BlockCard from '../../BlockCard';
import MapFallback from '../../MapFallback';
import SourceCredits from '../../credits/SourceCredits';
import DetectorCard from '../../traffic/DetectorCard';
import Drawer from './Drawer';
import Icon from './Icon';
import MapKey from './MapKey';
import Timeline from './Timeline';
import TopBar from './TopBar';
import './timeline.css';

const PARTS = [['map', 'Map options'], ['lists', 'Lists'], ['help', 'Help and sources']];

function Entries({ className, open, onToggle, icon }) {
  return PARTS.map(([part, title]) => (
    <button
      key={part} type="button" className={className} aria-expanded={open === part} aria-controls="tl-drawer"
      onClick={(event) => onToggle(event, part)}
    >
      {title}
      {icon && <Icon name={icon} />}
    </button>
  ));
}

/** The map across the page, the years across the bottom, and everything else in one drawer from the right. */
export default function Design({
  nightMode, onNightModeChange, compact, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, onRetryStreets, basemapEnabled, pick, detector,
  onClosePick, fires, onSelectWard, flood, traffic, wardText, index, mapErrors, onShow, announcer,
}) {
  const [open, setOpen] = useState(null);
  const opener = useRef(null);
  const wasOpen = useRef(null);
  // On a phone the drawer covers the page, so the page behind it is out of reach until it closes.
  const behind = Boolean(open) && compact;

  // After the page is back in reach, and without moving it: the map may just have been scrolled into view.
  useEffect(() => {
    if (wasOpen.current && !open) opener.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  function toggle(event, part) {
    opener.current = event.currentTarget;
    setOpen(open === part ? null : part);
  }
  // What was asked for shows on the map, which the drawer covers on a phone.
  const thenShowMap = (action) => (...args) => {
    if (compact) setOpen(null);
    action(...args);
  };
  const messages = (
    <>
      {!basemapEnabled && <p className="city-card" role="status">Streets and names are switched off for this deployment.</p>}
      {notices.map(([id, text]) => (
        <p key={id} className="city-card" role="status">
          {text}
          {id === 'openmaptiles' && hasMap && (
            <button type="button" className="city-button city-notice-retry" onClick={onRetryStreets}>Retry streets</button>
          )}
        </p>
      ))}
    </>
  );

  return (
    <div className={`app-container city-view design-timeline${nightMode ? ' night-mode' : ''}${open && !dataFailed ? ' tl-open' : ''}`}>
      <TopBar
        inert={behind} fires={dataFailed ? null : fires} onSelectWard={onSelectWard}
        nightMode={nightMode} onNightModeChange={onNightModeChange}
      >
        {!compact && !dataFailed && <Entries className="tl-bar-button" open={open} onToggle={toggle} />}
      </TopBar>
      <main className="tl-main">
        {dataFailed ? (
          <div className="tl-failure">
            <div role="alert">
              <p>{dataFailedText}</p>
              <button type="button" className="city-button" onClick={onRetryData}>Retry</button>
              <a href={`/?view=map&ward=${fires.wardId}`}>Open the ward map</a>
            </div>
            <SourceCredits />
          </div>
        ) : (
          <>
            <div className="tl-stage city-map-area" inert={behind}>
              {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
              {mapElement}
              {!usable && <MapFallback reason={fallbackReason} wardId={fires.wardId} />}
              {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
              {usable && (
                <p className="city-map-credit">
                  © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
                </p>
              )}
            </div>
            {usable && <MapKey inert={behind} year={fires.year} flood={flood} wardText={wardText} nightMode={nightMode} />}
            {/* On the map's free corner on a wide screen, between the map and the years on a phone. */}
            <div ref={panelsRef} className="tl-cards" inert={behind}>
              {pick?.kind === 'block' && <BlockCard block={pick.properties} onClose={onClosePick} />}
              {detector && <DetectorCard detector={detector.properties} onClose={onClosePick} />}
              {usable && !compact && messages}
            </div>
            <Timeline inert={behind} compact={compact} fires={fires} nightMode={nightMode} controlsRef={controlsRef} />
            {compact && (
              <div className="tl-more" inert={behind}>
                {usable && messages}
                <Entries className="tl-row" open={open} onToggle={toggle} icon="chevron" />
              </div>
            )}
            <Drawer
              open={open} title={PARTS.find(([part]) => part === open)?.[1]} modal={compact} onClose={() => setOpen(null)}
              usable={usable} hasMap={hasMap} places={places} onFly={thenShowMap(onFly)}
              onSelectWard={thenShowMap(onSelectWard)} onShow={onShow && thenShowMap(onShow)}
              fires={fires} flood={flood} traffic={traffic} wardText={wardText} index={index} mapErrors={mapErrors}
            />
          </>
        )}
      </main>
      {announcer}
    </div>
  );
}
