import { getWardRiskBand } from './riskBands';

export function topBaselineWards(wards) {
  return wards
    .filter((ward) => getWardRiskBand(ward.risk_score))
    .sort((a, b) => b.risk_score - a.risk_score || a.ward_id.localeCompare(b.ward_id))
    .slice(0, 5);
}
