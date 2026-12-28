import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MapContainer } from 'react-leaflet';
import { MAP_BASEMAP_ENABLED } from '../../config';
import { Icon } from '../glass/icons';
import Basemap from './Basemap';
import EventLayer from './EventLayer';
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
  onShowCity,
  activeBand,
  noticeTarget,
}) => {
  const [map, setMap] = useState(null);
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

  const glasgowCenter = [55.8642, -4.2518];
  const wardNames = new Map(geoData?.features?.map(({ properties }) => [properties.ward_id, properties.ward_name]));

  return (
    <>
      <div className={`risk-map-container risk-map-shell ${nightMode ? 'night-mode' : ''}`}>
        <MapContainer
          ref={setMap}
          center={glasgowCenter}
          zoom={11}
          maxZoom={19}
          zoomSnap={.25}
          className="risk-map-container"
          zoomControl={false}
          attributionControl={false}
        >
          {geoData && (
            <RiskLayer
              key={dataSource}
              lead={lead}
              highlightedBand={activeBand}
              forecastMode={Boolean(forecastPeriod)}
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
            <Basemap key={String(nightMode)} nightMode={nightMode} onUseBoundaries={onUseBoundaries} noticeTarget={noticeTarget} />
          )}
          {showPremises && <PremisesLayer onStatus={onPremisesStatus} wardNames={wardNames}
            onSelectWard={onSelectWard} noticeTarget={noticeTarget} />}
          {showEvents && <EventLayer months={overlayMonths} until={overlayUntil} onStatus={onEventsStatus}
            showDemoNotice={false} noticeTarget={noticeTarget} />}
        </MapContainer>
      </div>
      <nav className="city-tools" aria-label="Map tools">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => map?.zoomIn()}><Icon name="plus" /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => map?.zoomOut()}><Icon name="minus" /></button>
        <button type="button" aria-label="Show all Glasgow" title="Show all Glasgow" onClick={onShowCity}><Icon name="fit" /></button>
      </nav>
    </>
  );
};

export default RiskMap;
