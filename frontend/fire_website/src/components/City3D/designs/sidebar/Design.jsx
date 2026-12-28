import { useEffect, useRef, useState } from 'react';
import BlockCard from '../../BlockCard';
import MapFallback from '../../MapFallback';
import SourceCredits from '../../credits/SourceCredits';
import FloodKey from '../../flood/FloodKey';
import DetectorCard from '../../traffic/DetectorCard';
import { readCityLocation } from '../../useCityLocation';
import ColourKey from './ColourKey';
import Menu from './Menu';
import WardDetail from './WardDetail';
import WardList from './WardList';
import YearBar from './YearBar';
import './sidebar.css';

// The shape of public/favicon.svg, as in SiteHeader.jsx.
const FLAME = 'M13.2 1.2c.5 3.6 6.9 6.5 6.9 13.1a8.1 8.5 0 0 1-16.2 0c0-3 1.5-5.2 3.2-6.9.3 1.5 1 2.5 2.1 3.1-.1-3.3 1.1-6.7 4-8.8zM12 10.9a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 1 0 0-7.4z';
const wardInLink = () => readCityLocation().ward !== null;

/** A sidebar beside the map. Its lower part shows one thing at a time: the wards, one ward, or the menu. */
export default function Design({
  nightMode, onNightModeChange, compact, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, onRetryStreets, basemapEnabled, pick, detector,
  onClosePick, fires, onSelectWard, flood, traffic, wardText, index, mapErrors, onShow, announcer,
}) {
  const { ward, wardId, year } = fires;
  const [wardOpen, setWardOpen] = useState(wardInLink);
  const [menuOpen, setMenuOpen] = useState(false);
  const [seenWard, setSeenWard] = useState(wardId);
  const root = useRef(null);
  const press = useRef(null);
  // The selector to focus once the view has changed by a control that has gone with the old view.
  const focusNext = useRef(null);
  // How far the list was scrolled when a ward was opened from it.
  const listScroll = useRef(0);

  // Another ward, by a pick on the map: show it.
  if (wardId !== seenWard) {
    setSeenWard(wardId);
    setWardOpen(wardInLink());
    setMenuOpen(false);
  }

  useEffect(() => {
    const restore = () => setWardOpen(wardInLink());
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const view = menuOpen ? 'menu' : wardOpen ? 'ward' : 'list';
  useEffect(() => {
    root.current.querySelector('.sb-body')?.scrollTo?.(0, view === 'list' ? listScroll.current : 0);
    if (!focusNext.current) return;
    root.current.querySelector(focusNext.current)?.focus({ preventScroll: true });
    focusNext.current = null;
  }, [view]);

  // On a phone the map is above and may have been scrolled away.
  const showTop = () => compact && window.scrollTo?.(0, 0);

  function openWard(id) {
    listScroll.current = root.current.querySelector('.sb-body').scrollTop;
    focusNext.current = '.sb-ward h2';
    setWardOpen(true);
    onSelectWard(id);
    showTop();
  }

  function backToList() {
    focusNext.current = '.sb-list [aria-current]';
    setWardOpen(false);
    showTop();
  }

  // A pick in the ward that is already chosen changes nothing in the page's state, so the click itself opens it.
  function clickMap(event) {
    const from = press.current;
    if (event.target.tagName !== 'CANVAS' || !from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return;
    setWardOpen(true);
    setMenuOpen(false);
  }

  return (
    <div ref={root} className={`app-container city-view design-sidebar${nightMode ? ' night-mode' : ''}`} data-view={view}>
      <header className="sb-header">
        <a className="sb-brand" href="/" aria-label="Fire Sight overview">
          <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d={FLAME} /></svg>
          Fire Sight
        </a>
        {!dataFailed && (
          <button type="button" className="sb-quiet sb-menu-button" aria-expanded={menuOpen} aria-controls="sb-menu" onClick={() => {
            if (!menuOpen) showTop();
            setMenuOpen(!menuOpen);
          }}
          >
            {menuOpen ? 'Close menu' : 'Menu'}
          </button>
        )}
      </header>
      <main className="sb-main">
        {dataFailed ? (
          <div className="sb-failure">
            <h1>Dwelling fires by ward</h1>
            <div role="alert">
              <p>{dataFailedText}</p>
              <button type="button" className="city-button" onClick={onRetryData}>Retry</button>
            </div>
            <p><a href={`/?view=map&ward=${wardId}`}>Open the ward map</a></p>
            <SourceCredits />
          </div>
        ) : (
          <>
            <div
              className="sb-stage city-map-area"
              onPointerDown={(event) => { press.current = { x: event.clientX, y: event.clientY }; }}
              onClick={clickMap}
            >
              {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
              {mapElement}
              {!usable && <MapFallback reason={fallbackReason} wardId={wardId} />}
              {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
              {usable && (
                <p className="city-map-credit">
                  © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
                  {!compact && <>, © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a></>}
                </p>
              )}
            </div>
            <section id="city-controls" ref={controlsRef} tabIndex={-1} className="sb-controls" aria-labelledby="sb-title">
              <h1 id="sb-title">Dwelling fires by ward</h1>
              {year && <YearBar fires={fires} />}
              <ColourKey forecast={year?.forecast} nightMode={nightMode} />
            </section>
            {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
            <div ref={panelsRef} className="sb-body">
              {(pick?.kind === 'block' || detector) && (
                <div className="sb-pick">
                  {pick?.kind === 'block' && <BlockCard block={pick.properties} onClose={onClosePick} />}
                  {detector && <DetectorCard detector={detector.properties} onClose={onClosePick} />}
                </div>
              )}
              {usable && !basemapEnabled && <p className="sb-notice" role="status">Streets and names are switched off for this deployment.</p>}
              {usable && notices.map(([id, text]) => (
                <p key={id} className="sb-notice" role="status">
                  <span>{text}</span>
                  {id === 'openmaptiles' && hasMap && (
                    <button type="button" className="city-button" onClick={onRetryStreets}>Retry<span className="city-visually-hidden"> streets</span></button>
                  )}
                </p>
              ))}
              {!ward || !year ? <p role="status">Loading the city…</p> : (
                <>
                  {view === 'list' && <WardList fires={fires} nightMode={nightMode} onOpen={openWard} />}
                  {view === 'ward' && (
                    <WardDetail
                      fires={fires} nightMode={nightMode} onBack={backToList}
                      index={index} wardText={wardText} scenario={flood.scenario} onShow={onShow}
                    />
                  )}
                </>
              )}
              {/* Always in the page: the map's description for screen readers is in it. */}
              <Menu
                hidden={view !== 'menu'} compact={compact} nightMode={nightMode} onNightModeChange={onNightModeChange}
                places={places} hasMap={hasMap} usable={usable} wardId={wardId} flood={flood} traffic={traffic}
                wardText={wardText} mapErrors={mapErrors} onShow={onShow}
                onFly={(place) => {
                  onFly(place);
                  showTop();
                }}
              />
            </div>
          </>
        )}
      </main>
      {announcer}
    </div>
  );
}
