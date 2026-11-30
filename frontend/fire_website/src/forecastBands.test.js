import { describe, expect, it } from 'vitest';
import { getForecastBand } from './forecastBands';
import { projectionSummary } from './wardProjection';

describe('ward forecast map', () => {
  it.each([
    [0, 'zero'], [1, 'fewer'], [14, 'fewer'], [15, 'middle'], [29, 'middle'], [30, 'more'],
    [null, 'unavailable'], [undefined, 'unavailable'], ['0', 'unavailable'], [-1, 'unavailable'],
  ])('places %s in the %s band', (count, expected) => {
    expect(getForecastBand(count).id).toBe(expected);
  });

  it('uses the requested year and displays a zero-count estimate', () => {
    const prediction = {
      period_unit: 'financial_year',
      projections: [
        { lead: 1, financial_year: '2026/2027', forecast: 0 },
        { lead: 2, financial_year: '2027/2028', forecast: null },
        { lead: 3, financial_year: '2028/2029', forecast: 31 },
      ],
    };
    expect(projectionSummary(prediction, 1)).toMatchObject({
      period: 'FY 2026/2027', units: 'dwelling fires', step: { forecast: 0 },
    });
    expect(projectionSummary(prediction, 2)).toBeNull();
    expect(projectionSummary(prediction, 3)).toMatchObject({
      period: 'FY 2028/2029', units: 'dwelling fires', step: { forecast: 31 },
    });
  });
});
