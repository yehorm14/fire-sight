import { readFileSync } from 'node:fs';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { AHEAD, CHANCE_BANDS, areaAhead, chanceOf, councilAhead, isAhead, withChances, yearAhead } from './outlook';
import { bandColor, bandOf, keyOf } from './ukRisk';
import { ukLayer } from './ukLayer';

const ROOT = 'public/data/uk-risk';
const read = (path) => JSON.parse(readFileSync(`${ROOT}/${path}`, 'utf8'));
const BRADFORD = 'E08000032';
const { release } = read('current.json');

describe('the committed years ahead', () => {
  const about = read('outlook-1/manifest.json');
  const councils = read('outlook-1/councils.json');
  const { areas } = read(`outlook-1/england/${BRADFORD}.json`);

  it('belong to the release in use, and name the years the page works out', () => {
    expect(about.release).toBe(release);
    expect(about.ahead).toEqual(AHEAD);
    const { forecast_year: year } = read(`${release}/manifest.json`);
    expect(AHEAD.map((years) => yearAhead(year, years))).toEqual(about.years);
  });

  it('grow less certain with every step, for a council and for its areas', () => {
    for (const measure of ['homes', 'buildings']) {
      const steps = AHEAD.map((years) => councilAhead(councils, BRADFORD, measure, years));
      for (const [at, { low, expected, high }] of steps.entries()) {
        expect(low).toBeLessThan(expected);
        expect(expected).toBeLessThan(high);
        if (at) expect(high / low).toBeGreaterThan(steps[at - 1].high / steps[at - 1].low);
      }
      const riskiest = Object.keys(areas).reduce((a, b) => (areaAhead(areas, a, measure, 5).chance >= areaAhead(areas, b, measure, 5).chance ? a : b));
      const chances = AHEAD.map((years) => areaAhead(areas, riskiest, measure, years).chance);
      expect(chances).toEqual([...chances].sort((a, b) => b - a));
    }
  });
});

it('puts every chance on the map once, and refuses an area without one', () => {
  const areas = { A: [[[1, 0, 3, 60], [1, 0, 3, 40], [1, 0, 3, 20], [1, 0, 3, 5]], [[2, 0, 5, 9], [2, 0, 5, 8], [2, 0, 5, 7], [2, 0, 5, 6]]] };
  const features = [{ type: 'Feature', geometry: null, properties: { area: 'A', homes_score: 95 } }];
  const joined = withChances(features, areas);
  expect(joined[0].properties).toMatchObject({ homes_score: 95, homes_ahead_5: 60, homes_ahead_20: 5, buildings_ahead_10: 8 });
  expect(withChances(features, areas)).toBe(joined);
  expect(() => withChances([{ properties: { area: 'B' } }], areas)).toThrow('B');
  expect(areaAhead(areas, 'A', 'buildings', 15)).toEqual({ expected: 2, low: 0, high: 5, chance: 7 });
  expect([areaAhead(areas, 'B', 'homes', 5), areaAhead(undefined, 'A', 'homes', 5), councilAhead(null, 'X', 'homes', 5)]).toEqual([null, null, null]);
});

it('colours a year ahead as its key says', () => {
  const chance = chanceOf('homes', 10);
  const { value: expression } = createExpression(bandColor(CHANCE_BANDS, chance, false), { type: 'string' });
  for (const n of [0, 9, 10, 24, 25, 49, 50, 100]) {
    expect(expression.evaluate({ zoom: 9 }, { properties: { [chance]: n } })).toBe(keyOf(CHANCE_BANDS, false).find(({ id }) => id === bandOf(CHANCE_BANDS, n).id).color);
  }
  const uk = { shown: true, measure: 'homes', councils: 'c', areas: 'a', listed: null, bare: [], council: null, area: null };
  const colours = (state) => JSON.stringify(ukLayer.layers({ uk: { ...uk, ...state }, elsewhere: true }).ground.map(({ paint }) => paint['fill-color']));
  expect(colours({ chance })).toContain(chance);
  expect(colours({ chance })).not.toContain('score');
  expect(colours({ chance: null })).toContain('homes_score');
});

it('keeps the colour of this year on a council until its numbers for the year ahead have come, never black', () => {
  const uk = { shown: true, measure: 'homes', chance: chanceOf('homes', 10), councils: 'c', areas: 'a', listed: null, bare: [], council: null, area: null };
  const councils = ukLayer.layers({ uk, elsewhere: true }).ground.filter(({ source }) => source === 'uk-councils');
  expect(councils).toHaveLength(2);
  for (const { paint } of councils) {
    const { value: expression } = createExpression(paint['fill-color'], { type: 'color' });
    const color = (properties) => String(expression.evaluate({ zoom: 6 }, { properties }));
    expect(color({ homes: 25 })).toBe(color({ homes: 0, homes_ahead_10: 25 }));
    expect(color({ homes: 25 })).not.toBe(color({ homes: 0 }));
  }
});

it('knows only the years it offers', () => {
  expect(['5', '10', '15', '20', '25', '', null, '05'].map(isAhead)).toEqual([true, true, true, true, false, false, false, false]);
  expect(yearAhead('2095/96', 4)).toBe('2099/00');
});
