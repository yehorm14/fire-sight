const UNAVAILABLE = { id: 'unavailable', label: 'Unavailable', color: 'transparent', dashed: true };

export const FORECAST_BANDS = [
  { id: 'more', min: 30, label: '30 or more', color: '#184785' },
  { id: 'middle', min: 15, label: '15–29', color: '#3987bc' },
  { id: 'fewer', min: 1, label: '1–14', color: '#74c7db' },
  { id: 'zero', min: 0, label: '0', color: '#c6d9e8' },
  UNAVAILABLE,
];

export function getForecastBand(count) {
  if (!Number.isInteger(count) || count < 0) return UNAVAILABLE;
  return FORECAST_BANDS.find(({ min }) => count >= min);
}
