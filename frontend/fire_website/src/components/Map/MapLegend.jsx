import './Map.css';
import { RISK_BANDS } from '../../riskBands';
import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from '../../config';

const MapLegend = ({ hoveredRiskBand, onRiskBandHover }) => {
  return (
    <div className="map-legend" onMouseLeave={() => onRiskBandHover(null)}>
      <h4>Baseline Ward Risk</h4>
      <p className="legend-subtitle">
        {MAP_TILE_URL && MAP_TILE_ATTRIBUTION
          ? 'Colours show each ward’s baseline score.'
          : 'Ward boundaries shown without a street basemap.'}
      </p>
      
      {RISK_BANDS.map(({ id, label, min, max, color }) => (
        <div
          key={id}
          className={`legend-item ${hoveredRiskBand === id ? 'active' : ''}`}
          onMouseEnter={() => onRiskBandHover(id)}
        >
          <span className="color-box" style={{ backgroundColor: color }} aria-hidden="true" />
          <span>{label} ({min} - {max})</span>
        </div>
      ))}
      <p className="legend-subtitle">
        Premises and any sample events are illustrative overlays.
      </p>
    </div>
  );
};

export default MapLegend;
