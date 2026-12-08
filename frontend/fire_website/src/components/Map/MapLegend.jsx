import { WARD_SCALE_DESCRIPTION } from '../../riskBands';
import './Map.css';
import { ConcentrationMark, TextureStroke } from './WardPatterns';
import { patternSize, wardBands, wardFill, wardFillOpacity, wardMeasure } from './wardAppearance';

const MapLegend = ({
  forecastPeriod, lead, activeBand, pressedBand, onPreviewBand, onToggleBand,
  patterned = false, nightMode = false, features, showConcentration, selectedWardId,
}) => {
  const forecast = Boolean(forecastPeriod);
  const bands = wardBands(forecast);
  const counts = features && new Map();
  for (const { properties } of features ?? []) {
    const id = wardMeasure(properties, forecast, lead).band.id;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const selected = bands.find(({ id }) => id === pressedBand);
  const count = selected && counts ? counts.get(selected.id) ?? 0 : null;
  const ward = features?.find(({ properties }) => properties.ward_id === selectedWardId)?.properties;
  const wardValue = ward ? wardMeasure(ward, forecast, lead) : null;
  const period = forecastPeriod?.years?.map((year) => 'FY ' + year).join(' / ');

  return (
    <section className="map-legend" aria-label="Map legend">
      <h4>{forecast ? 'Dwelling-fire forecast' : 'Baseline Ward Risk'}</h4>
      <p className="legend-subtitle" aria-live="polite">
        {forecast ? (period || forecastPeriod.label) + ' · dwelling fires per ward per year' : WARD_SCALE_DESCRIPTION}
      </p>
      {bands.map((band) => (
        <button
          key={band.id}
          type="button"
          className={`legend-item legend-band${activeBand === band.id ? ' active' : ''}`}
          aria-pressed={pressedBand === band.id}
          onClick={() => onToggleBand(band.id)}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') onPreviewBand(band.id);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') onPreviewBand(null);
          }}
        >
          <span className={`color-box${band.dashed ? ' color-box--unavailable' : ''}`} aria-hidden="true">
            <svg viewBox={`0 0 ${patternSize} ${patternSize}`}>
              <rect width={patternSize} height={patternSize} fill={wardFill(band, nightMode)} opacity={wardFillOpacity} />
              {patterned && <TextureStroke band={band} />}
            </svg>
          </span>
          {wardValue?.band.id === band.id && <span className="legend-value-marker" aria-hidden="true" />}
          <span>
            {band.label}
            {counts && !counts.has(band.id) && ' · No wards'}
          </span>
        </button>
      ))}
      {showConcentration && (
        <div className="legend-item">
          <span className="color-box" aria-hidden="true">
            <svg viewBox="0 0 14 14"><ConcentrationMark /></svg>
          </span>
          <span>Has a DataZone scoring 75/100 or more</span>
        </div>
      )}
      <div className="legend-item">
        <span className="color-box color-box--selected" aria-hidden="true" />
        <span>{ward
          ? `${ward.ward_name} · ${wardValue.value == null ? 'Unavailable' : forecast ? `${wardValue.value} dwelling fires/year` : `${wardValue.value}/100`}`
          : 'Selected ward'}</span>
      </div>
      <p className="sr-only" role="status">
        {selected && (count === null ? `Highlighted ${selected.label}. Activate again to clear.`
          : `${count} ${count === 1 ? 'ward' : 'wards'} in ${selected.label}. Activate again to clear.`)}
      </p>
    </section>
  );
};

export default MapLegend;
