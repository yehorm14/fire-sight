import { FORECAST_BANDS, getForecastBand } from '../../forecastBands';
import { RISK_BANDS, getRiskBand } from '../../riskBands';
import { projectionSummary } from '../../wardProjection';

const unavailable = FORECAST_BANDS.at(-1);

export function wardBands(forecast) {
  return forecast ? FORECAST_BANDS : [...RISK_BANDS, unavailable];
}

export function wardMeasure(ward, forecast, lead) {
  if (forecast) {
    const count = projectionSummary(ward.prediction, lead)?.step.forecast;
    return { band: getForecastBand(count), value: count };
  }

  const band = getRiskBand(ward.risk_score);
  return { band: band ?? unavailable, value: band ? ward.risk_score : undefined };
}

export const patternSize = 14;
export const patternPaths = {
  low: 'M7 7h.1',
  medium: 'M4 10l6-6',
  high: 'M3 5h8M3 9h8',
  zero: 'M7 7h.1',
  fewer: 'M4 10l6-6',
  middle: 'M3 5h8M3 9h8',
  more: 'M7 3v8M3 7h8',
  unavailable: 'M4 4l6 6',
};

export function wardFill(band, nightMode) {
  const nightColors = {
    low: '#ffe193',
    medium: '#ff8d55',
    high: '#bd214b',
    zero: '#cedceb',
    fewer: '#89c4e3',
    middle: '#4393d1',
    more: '#384b99',
  };
  return nightMode ? nightColors[band.id] || band.color : band.color;
}

export const wardFillOpacity = 0.46;
