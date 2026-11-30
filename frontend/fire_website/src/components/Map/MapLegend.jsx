import './Map.css';
import { RISK_BANDS } from '../../riskBands';

const MapLegend = ({ hoveredRiskBand, onRiskBandHover }) => {
  return (
    <div className="map-legend" onMouseLeave={() => onRiskBandHover(null)}>
      <h4>Baseline Ward Risk</h4>
      <p className="legend-subtitle">
        Colours show each ward’s baseline score.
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
