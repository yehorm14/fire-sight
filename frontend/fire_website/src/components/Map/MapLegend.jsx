import './Map.css';
import { FORECAST_BANDS } from '../../forecastBands';
import { RISK_BANDS } from '../../riskBands';

const MapLegend = ({ forecastPeriod, hoveredRiskBand, onRiskBandHover }) => {
  const forecast = Boolean(forecastPeriod);
  const bands = forecast ? FORECAST_BANDS : RISK_BANDS;
  const period = forecastPeriod?.years?.map((year) => 'FY ' + year).join(' / ');

  return (
    <section className="map-legend" aria-label="Map legend" onMouseLeave={() => onRiskBandHover(null)}>
      <h4>{forecast ? 'Dwelling-fire forecast' : 'Baseline Ward Risk'}</h4>
      <p className="legend-subtitle" aria-live="polite">
        {forecast ? (period || forecastPeriod.label) + ' · dwelling fires per ward' : 'Baseline score out of 100'}
      </p>
      {bands.map(({ id, label, min, max, color, dashed }) => (
        <div
          key={id}
          className={`legend-item ${hoveredRiskBand === id ? 'active' : ''}`}
          onMouseEnter={() => onRiskBandHover(id)}
        >
          <span className={`color-box${dashed ? ' color-box--unavailable' : ''}`} style={{ backgroundColor: color }} aria-hidden="true" />
          <span>{forecast ? label : `${label} (${min} - ${max})`}</span>
        </div>
      ))}
    </section>
  );
};

export default MapLegend;
