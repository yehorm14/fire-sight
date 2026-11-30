import { useState } from 'react';
import { MapContainer, TileLayer, ZoomControl } from 'react-leaflet';
import EventLayer from './EventLayer';
import MapLegend from './MapLegend';
import PremisesLayer from './PremisesLayer';
import RiskLayer from './RiskLayer';
import 'leaflet/dist/leaflet.css';
import './Map.css';
import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from '../../config';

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
    <div className={`risk-map-container ${nightMode ? 'night-mode' : ''}`}>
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
      >
        {MAP_TILE_URL && MAP_TILE_ATTRIBUTION && (
          <TileLayer url={MAP_TILE_URL} attribution={MAP_TILE_ATTRIBUTION} />
        )}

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
    </div>
  );
};

export default RiskMap;
