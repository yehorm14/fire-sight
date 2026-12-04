import { useState } from 'react';
import { MapContainer, ZoomControl } from 'react-leaflet';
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
  showPremises = true,
  showEvents = true,
  geoData,
  selectedWardId,
  onSelectWard,
}) => {
  const [highlight, setHighlight] = useState(null);
  const measure = forecastPeriod ? 'forecast' : 'baseline';
  const hoveredBand = highlight?.measure === measure ? highlight.band : null;
  const glasgowCenter = [55.8642, -4.2518];
  const [initialZoom] = useState(() => window.matchMedia('(max-width: 720px)').matches ? 11 : 12);

  return (
    <div className={`risk-map-container risk-map-shell ${nightMode ? 'night-mode' : ''}`}>
      <MapLegend
        forecastPeriod={forecastPeriod}
        hoveredRiskBand={hoveredBand}
        onRiskBandHover={(band) => setHighlight(band ? { measure, band } : null)}
      />

      <MapContainer
        center={glasgowCenter}
        zoom={initialZoom}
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
            dataSource={dataSource}
            geoData={geoData}
            selectedWardId={selectedWardId}
            onSelectWard={onSelectWard}
          />
        )}
        {showPremises && <PremisesLayer />}
        {showEvents && <EventLayer timeFrame={overlayTimeFrame} />}
        <ZoomControl position="bottomleft" />
      </MapContainer>
      <MapCredits showBoundaryCredits={Boolean(geoData)} />
    </div>
  );
};

export default RiskMap;
