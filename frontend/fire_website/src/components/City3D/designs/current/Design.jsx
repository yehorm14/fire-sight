import SiteHeader from '../../../SiteHeader';
import BlockCard from '../../BlockCard';
import BlocksPanel from '../../BlocksPanel';
import MapFallback from '../../MapFallback';
import MapHelp from '../../MapHelp';
import PlaceMenu from '../../PlaceMenu';
import SourceCredits from '../../credits/SourceCredits';
import FiresLegend from '../../fires/FiresLegend';
import FiresPanel from '../../fires/FiresPanel';
import WardTable from '../../fires/WardTable';
import FloodKey from '../../flood/FloodKey';
import FloodPanel from '../../flood/FloodPanel';
import DetectorCard from '../../traffic/DetectorCard';
import TrafficPanel from '../../traffic/TrafficPanel';

/** Everything on the page around the map. CityView holds the state and the map. */
export default function Design({
  nightMode, onNightModeChange, compact, mapElement, usable, hasMap, fallbackReason, dataFailed, dataFailedText,
  onRetryData, skipMap, controlsRef, panelsRef, places, onFly, notices, onRetryStreets, basemapEnabled, pick, detector,
  onClosePick, fires, onSelectWard, flood, traffic, wardText, index, mapErrors, onShow, announcer,
}) {
  const { wardId, year } = fires;
  // Notices and the picked block's card head the side column on a wide screen and sit under the map on a
  // small one. Over the map, a short one squeezed them until they could not be read.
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
  const cards = (
    <>
      {pick?.kind === 'block' && <BlockCard block={pick.properties} onClose={onClosePick} />}
      {detector && <DetectorCard detector={detector.properties} onClose={onClosePick} />}
    </>
  );

  return (
    <div className={`app-container city-view${nightMode ? ' night-mode' : ''}`}>
      <SiteHeader overviewHref="/" title="Glasgow in 3D" nightMode={nightMode} onNightModeChange={onNightModeChange}>
        <a className="city-header-link" href={`/?view=map&ward=${wardId}`}>Ward map</a>
      </SiteHeader>
      <main className="city-main">
        {dataFailed ? (
          <div className="city-failure" role="alert">
            <p>{dataFailedText}</p>
            <button type="button" className="city-button" onClick={onRetryData}>Retry</button>
            <a className="city-header-link" href={`/?view=map&ward=${wardId}`}>Open the ward map</a>
          </div>
        ) : (
          <>
            <div className="city-stage city-map-area">
              {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
              {mapElement}
              {!usable && <MapFallback reason={fallbackReason} wardId={wardId} />}
              {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
              {usable && (
                <>
                  <div className="city-overlay">
                    <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />
                  </div>
                  {!compact && <FiresLegend year={year} nightMode={nightMode} />}
                  {/* The full credits are at the end of the side column, so the street map's own stay on the map. */}
                  <p className="city-map-credit">
                    © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
                    {!compact && <>, © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a></>}
                  </p>
                </>
              )}
            </div>
            {/* Under a small map, which it would cover a sixth of. */}
            {usable && compact && <FiresLegend year={year} nightMode={nightMode} below />}
            {usable && compact && <div className="city-notes">{cards}</div>}
            {/* Under the map, not on it: a short map has no room for it beside the legend and a card. */}
            {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
            {/* After the key: a notice must not push the key off a small phone's first screen. */}
            {usable && compact && <div className="city-notes">{messages}</div>}
            <aside ref={panelsRef} className="city-panels" aria-label="Dashboard">
              {usable && !compact && <div className="city-notes">{messages}{cards}</div>}
              <div id="city-controls" ref={controlsRef} tabIndex={-1} className="city-controls">
                <FiresPanel fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />
              </div>
              <FloodPanel flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />
              <TrafficPanel traffic={traffic} />
              <section className="city-panel city-extras" aria-labelledby="city-extras-title">
                <h2 id="city-extras-title" className="city-visually-hidden">Lists, help and sources</h2>
                {fires.ward && fires.year && (
                  <WardTable wards={fires.wards} year={fires.year} wardId={fires.wardId} onSelect={onSelectWard} />
                )}
                <BlocksPanel ward={fires.ward} index={index} wardText={wardText} onShow={onShow} />
                {usable && <MapHelp stacked={compact} />}
                <SourceCredits />
              </section>
            </aside>
          </>
        )}
        {dataFailed && <SourceCredits />}
      </main>
      {announcer}
    </div>
  );
}
