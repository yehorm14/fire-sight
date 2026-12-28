import { FORECAST_BANDS } from '../../../forecastBands';

const NIGHT = { zero: '#ffe3cf', fewer: '#ff9d73', middle: '#d93c28', more: '#8f1530' };

export const wardFill = (band, nightMode) => (nightMode && NIGHT[band.id]) || band.color;

/** The colours of the key, highest first, without the one for wards that have no number. */
export const keySteps = (nightMode) => FORECAST_BANDS.filter(({ dashed }) => !dashed)
  .map((band) => ({ id: band.id, label: band.label, color: wardFill(band, nightMode) }));
