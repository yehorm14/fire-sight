import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MapContainer, ZoomControl } from 'react-leaflet';
import LegendCard from './LegendCard';
import { EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from '../../config';
import Basemap, { MapCredits } from './Basemap';
import EventLayer from './EventLayer';
import MapLegend from './MapLegend';
import PremisesLayer from './PremisesLayer';
import RiskLayer from './RiskLayer';
import 'leaflet/dist/leaflet.css';
import './Map.css';

const RiskMap = ({
  lead,
  overlayMonths,
  overlayUntil,
  forecastPeriod,
  dataSource = 'mock',
  nightMode = false,
  patterned = false,
  showConcentration = false,
  showBasemap = true,
  onUseBoundaries,
  showPremises = false,
  showEvents = false,
  geoData,
  selectedWardId,
  onSelectWard,
  frameRevision,
  onPremisesStatus,
  onEventsStatus,
  onShowCity, onOpenLayers, sourceControls, options, recovery,
}) => {
  const [map, setMap] = useState(null);
  const [notices, setNotices] = useState(null);
  const [credits, setCredits] = useState(null);
  // What was last framed, and whether the person has moved the map since. It lives here because
  // RiskLayer is remounted for each data source and is absent while wards load.
  const framing = useRef({ moved: false, ward: '', revision: 0 });
  const previousSource = useRef(dataSource);

  // The Sample and Model buttons go straight from one source to the other, which frames again.
  // A retried status request passes through no source on the way. A layout effect runs before
  // RiskLayer's framing.
  useLayoutEffect(() => {
    if (previousSource.current && dataSource && previousSource.current !== dataSource) framing.current.moved = false;
    previousSource.current = dataSource;
  }, [dataSource]);

  useEffect(() => {
    if (!map) return;
    // The pan that brings a popup into view is not the person's move.
    let ownPan = false;
    const onAutoPan = () => { ownPan = true; };
    const onMoveEnd = () => { ownPan = false; };
    const onMoveStart = () => {
      if (!ownPan) Object.assign(framing.current, { moved: true, revision: frameRevision });
    };
    map.on('autopanstart', onAutoPan).on('moveend', onMoveEnd).on('movestart', onMoveStart);
    return () => map.off('autopanstart', onAutoPan).off('moveend', onMoveEnd).off('movestart', onMoveStart);
  }, [map, frameRevision]);

  useLayoutEffect(() => {
    const explorer = notices?.closest('.ward-map-explorer');
    const header = explorer?.querySelector('.explorer-top');
    if (!header) return;

    function measure() {
      const top = explorer.getBoundingClientRect().top;
      const creditHeight = credits ? credits.clientHeight - (parseFloat(getComputedStyle(credits).paddingBottom) || 0) : 0;
      explorer.style.setProperty('--measured-credit-height', creditHeight + 'px');
      explorer.style.setProperty('--chrome-end', header.getBoundingClientRect().bottom - top + 'px');
      explorer.style.setProperty('--notice-end', notices.getBoundingClientRect().bottom - top + 'px');
    }

    const observer = new ResizeObserver(measure);
    for (const element of [header, notices, credits]) if (element) observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [notices, credits]);
  const measure = forecastPeriod ? 'forecast' : 'baseline';
  const scope = dataSource + ':' + measure;
  const [highlight, setHighlight] = useState({ scope, pressed: null, preview: null });
  if (highlight.scope !== scope) {
    setHighlight({ scope, pressed: null, preview: null });
  }
  const activeBand = highlight.pressed ?? highlight.preview;
  const glasgowCenter = [55.8642, -4.2518];
  const wardNames = new Map(geoData?.features?.map(({ properties }) => [properties.ward_id, properties.ward_name]));

  function previewBand(band) {
    setHighlight((current) => current.pressed || current.preview === band ? current : { ...current, preview: band });
  }

  function toggleBand(band) {
    setHighlight((current) => ({ ...current, pressed: current.pressed === band ? null : band, preview: null }));
  }

  return (
    <>
      <div className={`risk-map-container risk-map-shell ${nightMode ? 'night-mode' : ''}`}>
        <MapContainer
          ref={setMap}
          center={glasgowCenter}
          zoom={11}
          maxZoom={19}
          className="risk-map-container"
          zoomControl={false}
          attributionControl={false}
        >
          {geoData && (
            <RiskLayer
              key={dataSource}
              lead={lead}
              highlightedBand={activeBand}
              forecastMode={measure === 'forecast'}
              nightMode={nightMode}
              patterned={patterned}
              showConcentration={showConcentration}
              geoData={geoData}
              selectedWardId={selectedWardId}
              onSelectWard={onSelectWard}
              frameRevision={frameRevision}
              framing={framing}
            />
          )}
          {(showBasemap || !MAP_BASEMAP_ENABLED) && (
            <Basemap key={String(nightMode)} nightMode={nightMode} onUseBoundaries={onUseBoundaries} noticeTarget={notices} />
          )}
          {showPremises && <PremisesLayer onStatus={onPremisesStatus} wardNames={wardNames}
            onSelectWard={onSelectWard} noticeTarget={notices} />}
          {showEvents && <EventLayer months={overlayMonths} until={overlayUntil} onStatus={onEventsStatus}
            showDemoNotice={false} noticeTarget={notices} />}
          {!onShowCity && <ZoomControl position="bottomleft" />}
        </MapContainer>
      </div>
      {onShowCity && (
        <nav className="explorer-map-tools" aria-label="Map tools">
          <button type="button" aria-label="Zoom in" data-tooltip="Zoom in" onClick={() => map?.zoomIn()}><span aria-hidden="true">+</span></button>
          <button type="button" aria-label="Zoom out" data-tooltip="Zoom out" onClick={() => map?.zoomOut()}><span aria-hidden="true">−</span></button>
          <button type="button" aria-label="Show all Glasgow" data-tooltip="Show all Glasgow" onClick={onShowCity}><span aria-hidden="true">⤢</span></button>
          <button type="button" aria-label="Layers" data-tooltip="Layers" onClick={onOpenLayers}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />
            </svg>
          </button>
        </nav>
      )}
      <div className="explorer-side">
        {options}
        <LegendCard sourceControls={sourceControls} dataSource={dataSource}
          summary={forecastPeriod ? 'Dwelling fires per ward per year' : 'Baseline score / 100'}>
        <MapLegend
          selectedWardId={selectedWardId}
          features={geoData?.features}
          forecastPeriod={forecastPeriod}
          lead={lead}
          patterned={patterned}
          showConcentration={showConcentration}
          nightMode={nightMode}
          activeBand={activeBand}
          pressedBand={highlight.pressed}
          onPreviewBand={previewBand}
          onToggleBand={toggleBand}
        />
        </LegendCard>
      </div>
      <div ref={setNotices} className="map-feed-notices">{recovery}</div>
      <MapCredits containerRef={setCredits} nightMode={nightMode} showBasemap={showBasemap} showBoundaryCredits={Boolean(geoData)} showSampleEvents={showEvents && EVENTS_DEMO_MODE} />
    </>
  );
};

export default RiskMap;
