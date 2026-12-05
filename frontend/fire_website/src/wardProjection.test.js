import { expect, it } from 'vitest';
import { forecastReleaseDescription } from './wardProjection';

it('accepts absent or incomplete forecast release metadata', () => {
  expect(forecastReleaseDescription({})).toBe('');
  expect(forecastReleaseDescription({ forecast_release: {} })).toBe('');
  expect(forecastReleaseDescription({
    forecast_release: { observation_source: { label: 'SFRS' }, boundary: null },
  })).toBe('');
});
