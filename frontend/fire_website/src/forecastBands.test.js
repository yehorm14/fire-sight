import { describe, expect, it } from 'vitest';
import { wardFill } from './components/Map/wardAppearance';
import { FORECAST_BANDS, getForecastBand } from './forecastBands';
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

/** WCAG relative luminance and CIELAB, from linear RGB. */
const linear = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const times = (matrix, vector) => matrix.map((row) => row.reduce((sum, v, i) => sum + v * vector[i], 0));
const luminance = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
function lab(rgb) {
  const [x, y, z] = times([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], rgb.map((v) => Math.min(1, Math.max(0, v))))
    .map((v, i) => v / [0.95047, 1, 1.08883][i]).map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
// Machado, Oliveira and Fernandes 2009, full severity.
const SIGHT = {
  'full colour vision': [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const steps = FORECAST_BANDS.filter(({ min }) => min !== undefined).sort((a, b) => a.min - b.min);

describe.each([['day', false], ['night', true]])('the fire colours by %s', (_, nightMode) => {
  it.each(Object.entries(SIGHT))('get darker step by step and stay well apart with %s', (__, matrix) => {
    const seen = steps.map((band) => lab(times(matrix, linear(wardFill(band, nightMode)))));
    for (let at = 1; at < seen.length; at += 1) {
      expect(seen[at - 1][0] - seen[at][0]).toBeGreaterThan(10);
      expect(Math.hypot(...seen[at].map((v, i) => v - seen[at - 1][i]))).toBeGreaterThan(20);
    }
  });

  it('carry the ward figure in readable text', () => {
    for (const band of steps) {
      const fill = luminance(linear(wardFill(band, nightMode)));
      const text = ['middle', 'more'].includes(band.id) ? 1 : luminance(linear('#1f1a1b'));
      expect((Math.max(fill, text) + 0.05) / (Math.min(fill, text) + 0.05), band.id).toBeGreaterThanOrEqual(4.5);
    }
  });
});
