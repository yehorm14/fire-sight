import { expect, it } from 'vitest';
import { getRiskBand, getWardRiskBand, highDataZoneSummary, WARD_RISK_BANDS } from './riskBands';

it('keeps the fixed score boundaries and distinguishes missing from measured zero', () => {
  for (const [index, low, high] of [[0, 0, 27], [1, 28, 35], [2, 36, 43], [3, 44, 51], [4, 52, 100]]) {
    expect(getWardRiskBand(low)).toBe(WARD_RISK_BANDS[index]);
    expect(getWardRiskBand(high)).toBe(WARD_RISK_BANDS[index]);
  }
  for (const missing of [null, undefined, '0', -1, 101, NaN]) {
    expect(getWardRiskBand(missing)).toBeNull();
  }
  expect(getRiskBand(74).id).toBe('medium');
  expect(getRiskBand(75).id).toBe('high');
});

it('names a measured zero and marks missing geographic counts unavailable', () => {
  expect(highDataZoneSummary({ high_zone_count: 0, zone_count: 34 })).toBe('0 of 34 DataZones rated High');
  expect(highDataZoneSummary({ high_zone_count: 3, zone_count: 34 })).toBe('3 of 34 DataZones rated High');
  expect(highDataZoneSummary({ high_zone_count: null, zone_count: null })).toBe('High DataZone count unavailable');
});
