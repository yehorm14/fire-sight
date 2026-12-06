import { useState } from 'react';
import { MapContainer, ZoomControl } from 'react-leaflet';
import { EVENTS_DEMO_MODE } from '../../config';
import Basemap, { MapCredits } from './Basemap';
import EventLayer from './EventLayer';
import MapLegend from './MapLegend';
import PremisesLayer from './PremisesLayer';
import RiskLayer from './RiskLayer';
import 'leaflet/dist/leaflet.css';
import './Map.css';

const RiskMap = ({
  lead,
  overlayTimeFrame,
  forecastPeriod,
  dataSource = 'mock',
  nightMode = false,
  showPremises = false,
  showEvents = false,
  geoData,
  selectedWardId,
  onSelectWard,
  frameRevision,
  onPremisesStatus,
  onEventsStatus,
}) => {
  const [highlight, setHighlight] = useState(null);
  const measure = forecastPeriod ? 'forecast' : 'baseline';
  const hoveredBand = highlight?.measure === measure ? highlight.band : null;
  const glasgowCenter = [55.8642, -4.2518];


  return (
    <div className={`risk-map-container risk-map-shell ${nightMode ? 'night-mode' : ''}`}>
      <MapContainer
        center={glasgowCenter}
        zoom={11}
        className="risk-map-container"
        zoomControl={false}
        attributionControl={false}
      >
        <Basemap />

        {geoData && (
          <RiskLayer
            key={dataSource}
            lead={lead}
            hoveredRiskBand={hoveredBand}
            forecastMode={measure === 'forecast'}
            nightMode={nightMode}
            geoData={geoData}
            selectedWardId={selectedWardId}
            onSelectWard={onSelectWard}
            frameRevision={frameRevision}
          />
        )}
        <div className="map-feed-notices">
          {showPremises && <PremisesLayer onStatus={onPremisesStatus} />}
          {showEvents && <EventLayer timeFrame={overlayTimeFrame} onStatus={onEventsStatus} showDemoNotice={false} />}
        </div>
        <ZoomControl position="bottomleft" />
      </MapContainer>
      <MapLegend
        forecastPeriod={forecastPeriod}
        hoveredRiskBand={hoveredBand}
        onRiskBandHover={(band) => setHighlight(band ? { measure, band } : null)}
      />
      <MapCredits showBoundaryCredits={Boolean(geoData)} showSampleEvents={showEvents && EVENTS_DEMO_MODE} />
    </div>
  );
};

export default RiskMap;
