const UNAVAILABLE = { id: 'unavailable', label: 'Unavailable', color: 'transparent', dashed: true };

// One red from pale to dark. Each step is darker than the last, so the order also reads without seeing
// red, and in simulated protanopia, deuteranopia and tritanopia no two steps come close.
export const FORECAST_BANDS = [
  { id: 'more', min: 30, label: '30 or more', color: '#7d0b1f' },
  { id: 'middle', min: 15, label: '15–29', color: '#d43a26' },
  { id: 'fewer', min: 1, label: '1–14', color: '#f9a37c' },
  { id: 'zero', min: 0, label: '0', color: '#fde4d3' },
  UNAVAILABLE,
];

export function getForecastBand(count) {
  if (!Number.isInteger(count) || count < 0) return UNAVAILABLE;
  return FORECAST_BANDS.find(({ min }) => count >= min);
}
