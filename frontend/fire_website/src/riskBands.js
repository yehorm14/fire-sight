const bands = [
  { id: 'high', label: 'High Risk', min: 75, color: '#9d0208' },
  { id: 'medium', label: 'Medium Risk', min: 40, color: '#e85d04' },
  { id: 'low', label: 'Low Risk', min: 0, color: '#ffba08' },
];

export const RISK_BANDS = bands.map((band, index) => ({
  ...band,
  max: index === 0 ? 100 : bands[index - 1].min - 1,
}));

export function getRiskBand(score) {
  if (!Number.isFinite(score) || score < 0 || score > 100) return null;
  return RISK_BANDS.find(({ min }) => score >= min);
}

// The display clips a 0–100 ward score to a fixed 20–60 scale with five equal steps.
// Scores outside the display scale share its end colours.
export const WARD_RISK_BANDS = [
  { id: 'ward-1', min: 0, max: 27, label: '0–27', color: '#ffe293', nightColor: '#ffe6a1', texture: 'M7 7h.1' },
  { id: 'ward-2', min: 28, max: 35, label: '28–35', color: '#f9ae55', nightColor: '#ffc45c', texture: 'M4 10l6-6' },
  { id: 'ward-3', min: 36, max: 43, label: '36–43', color: '#f17838', nightColor: '#f7964f', texture: 'M3 5h8M3 9h8' },
  { id: 'ward-4', min: 44, max: 51, label: '44–51', color: '#cc3945', nightColor: '#ed6d66', texture: 'M7 3v8M3 7h8' },
  { id: 'ward-5', min: 52, max: 100, label: '52–100', color: '#871b46', nightColor: '#a63a66', texture: 'M7 3l4 4-4 4-4-4z' },
];

export const WARD_SCALE_DESCRIPTION = 'Absolute baseline score out of 100. Colour scale clipped to 20–60.';

export function getWardRiskBand(score) {
  if (!Number.isFinite(score) || score < 0 || score > 100) return null;
  return WARD_RISK_BANDS.findLast(({ min }) => score >= min);
}

export function highDataZoneCount({ high_zone_count: high, zone_count: total }) {
  return Number.isInteger(high) && Number.isInteger(total) && high >= 0 && total > 0 && high <= total
    ? high
    : null;
}

export function highDataZoneSummary(ward) {
  const high = highDataZoneCount(ward);
  return high === null ? 'High DataZone count unavailable' : `${high} of ${ward.zone_count} DataZones rated High`;
}
