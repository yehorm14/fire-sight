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
  dataSource = 'mock',
  nightMode = false,
  showPremises = true,
  geoData,
  selectedWardId,
  onSelectWard,
}) => {
  const [hoveredRiskBand, setHoveredRiskBand] = useState(null);
  const glasgowCenter = [55.8642, -4.2518];

  return (
    <div className={`risk-map-container risk-map-shell ${nightMode ? 'night-mode' : ''}`}>
      <MapLegend
        hoveredRiskBand={hoveredRiskBand}
        onRiskBandHover={setHoveredRiskBand}
      />

      <MapContainer
        center={glasgowCenter}
        zoom={12}
        className="risk-map-container"
        zoomControl={false}
        attributionControl={false}
      >
        <Basemap />
        <ZoomControl position="bottomleft" />

        {geoData && (
          <RiskLayer
            key={dataSource}
            lead={lead}
            hoveredRiskBand={hoveredRiskBand}
            dataSource={dataSource}
            geoData={geoData}
            selectedWardId={selectedWardId}
            onSelectWard={onSelectWard}
          />
        )}
        {showPremises && <PremisesLayer timeFrame={overlayTimeFrame} focus="city-centre" riskBandFilter="high" />}
        <EventLayer timeFrame={overlayTimeFrame} />
      </MapContainer>
      <MapCredits showBoundaryCredits={Boolean(geoData)} />
    </div>
  );
};

export default RiskMap;
