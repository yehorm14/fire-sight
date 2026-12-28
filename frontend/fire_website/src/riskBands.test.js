import { expect, it } from 'vitest';
import { getRiskBand, highDataZoneSummary } from './riskBands';

it('keeps the fixed score boundaries and distinguishes missing from measured zero', () => {
  for (const missing of [null, undefined, '0', -1, 101, NaN]) {
    expect(getRiskBand(missing)).toBeNull();
  }
  expect(getRiskBand(0).id).toBe('low');
  expect(getRiskBand(74).id).toBe('medium');
  expect(getRiskBand(75).id).toBe('high');
});

it('names a measured zero and marks missing geographic counts unavailable', () => {
  expect(highDataZoneSummary({ high_zone_count: 0, zone_count: 34 })).toBe('0 of 34 DataZones rated High');
  expect(highDataZoneSummary({ high_zone_count: 3, zone_count: 34 })).toBe('3 of 34 DataZones rated High');
  expect(highDataZoneSummary({ high_zone_count: null, zone_count: null })).toBe('High DataZone count unavailable');
});
