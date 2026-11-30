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
  // Match descending minimums so fractional scores follow the same cutoffs.
  return RISK_BANDS.find(({ min }) => score >= min) ?? RISK_BANDS.at(-1);
}
