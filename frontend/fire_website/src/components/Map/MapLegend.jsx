import './Map.css';
import { TextureStroke } from './WardPatterns';
import { patternSize, wardBands, wardFill, wardFillOpacity } from './wardAppearance';

const MapLegend = ({ forecastPeriod, hoveredRiskBand, onRiskBandHover, patterned = false, nightMode = false }) => {
  const forecast = Boolean(forecastPeriod);
  const bands = wardBands(forecast);
  const period = forecastPeriod?.years?.map((year) => 'FY ' + year).join(' / ');

  return (
    <section className="map-legend" aria-label="Map legend" onMouseLeave={() => onRiskBandHover(null)}>
      <h4>{forecast ? 'Dwelling-fire forecast' : 'Baseline Ward Risk'}</h4>
      <p className="legend-subtitle" aria-live="polite">
        {forecast ? (period || forecastPeriod.label) + ' · dwelling fires per ward' : 'Baseline score out of 100'}
      </p>
      {bands.map((band) => (
        <div
          key={band.id}
          className={`legend-item ${hoveredRiskBand === band.id ? 'active' : ''}`}
          onMouseEnter={() => onRiskBandHover(band.id)}
        >
          <span className={`color-box${band.dashed ? ' color-box--unavailable' : ''}`} aria-hidden="true">
            <svg viewBox={`0 0 ${patternSize} ${patternSize}`}>
              <rect width={patternSize} height={patternSize} fill={wardFill(band, nightMode)} opacity={wardFillOpacity} />
              {patterned && <TextureStroke band={band} />}
            </svg>
          </span>
          <span>{forecast || band.dashed ? band.label : `${band.label} (${band.min} - ${band.max})`}</span>
        </div>
      ))}
      <div className="legend-item" onMouseEnter={() => onRiskBandHover(null)}>
        <span className="color-box color-box--selected" aria-hidden="true" />
        <span>Selected ward</span>
      </div>
    </section>
  );
};

export default MapLegend;
