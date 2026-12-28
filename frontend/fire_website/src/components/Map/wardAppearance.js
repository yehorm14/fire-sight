import { FORECAST_BANDS, getForecastBand } from '../../forecastBands';
import { WARD_RISK_BANDS, getWardRiskBand } from '../../riskBands';
import { projectionSummary } from '../../wardProjection';

const unavailable = FORECAST_BANDS.at(-1);
const forecastLegendBands = [...FORECAST_BANDS.slice(0, -1).reverse(), unavailable];

export function wardBands(forecast) {
  return forecast ? forecastLegendBands : [...WARD_RISK_BANDS, unavailable];
}

export function wardMeasure(ward, forecast, lead) {
  if (forecast) {
    const count = projectionSummary(ward.prediction, lead)?.step.forecast;
    return { band: getForecastBand(count), value: count };
  }

  const band = getWardRiskBand(ward.risk_score);
  return { band: band ?? unavailable, value: band ? ward.risk_score : undefined };
}

export function describeValue(value, forecast) {
  if (value == null) return forecast ? 'Estimate unavailable' : 'Score unavailable';
  return forecast ? `${value} dwelling fires` : `${value} out of 100`;
}

export const patternSize = 14;
export const patternPaths = {
  zero: 'M7 7h.1',
  fewer: 'M4 10l6-6',
  middle: 'M3 5h8M3 9h8',
  more: 'M7 3v8M3 7h8',
  unavailable: 'M4 4l6 6',
};

export function wardFill(band, nightMode) {
  const nightColors = {
    zero: '#ffe3cf',
    fewer: '#ff9d73',
    middle: '#d93c28',
    more: '#8f1530',
  };
  return nightMode ? band.nightColor ?? nightColors[band.id] ?? band.color : band.color;
}

export const wardFillOpacity = 0.46;

/** The colours of a key, highest first, without the one for wards that have no number. */
export function keySteps(forecast, nightMode) {
  return wardBands(forecast).filter(({ dashed }) => !dashed).reverse()
    .map((band) => ({ id: band.id, label: band.label, color: wardFill(band, nightMode) }));
}
