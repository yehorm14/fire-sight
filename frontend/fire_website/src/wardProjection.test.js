import { expect, it } from 'vitest';
import { forecastReleaseDescription, projectionSummary } from './wardProjection';

it('accepts absent or incomplete forecast release metadata', () => {
  expect(forecastReleaseDescription({})).toBe('');
  expect(forecastReleaseDescription({ forecast_release: {} })).toBe('');
  expect(forecastReleaseDescription({
    forecast_release: { observation_source: { label: 'SFRS' }, boundary: null },
  })).toBe('');
});

it('omits malformed projection lists, bounds and financial years', () => {
  expect(projectionSummary({ projections: {} }, 1)).toBeNull();
  expect(projectionSummary({
    period_unit: 'financial_year',
    projections: [null, { lead: 1, forecast: 2, financial_year: {}, lower: {}, upper: 5 }],
  }, 1)).toMatchObject({ period: 'Financial-year step 1', uncertainty: '' });
});
