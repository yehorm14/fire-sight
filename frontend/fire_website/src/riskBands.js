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

export function highDataZoneCount({ high_zone_count: high, zone_count: total }) {
  return Number.isInteger(high) && Number.isInteger(total) && high >= 0 && total > 0 && high <= total
    ? high
    : null;
}

export function highDataZoneSummary(ward) {
  const high = highDataZoneCount(ward);
  return high === null ? 'High DataZone count unavailable' : `${high} of ${ward.zone_count} DataZones rated High`;
}
