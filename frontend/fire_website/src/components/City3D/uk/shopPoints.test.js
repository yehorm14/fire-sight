import { readFileSync } from 'node:fs';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { expect, it } from 'vitest';
import { FIRST, LIMITS, SHOPS, formatPoints, parsePoints, scoreExpression, scoreOf, shopProperties, shopsText, signed, withPoints } from './shopPoints';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const EXAMPLES = read('../../data-pipeline/uk_risk/rules/points-examples.json');

it('gives the answers proved for the rule, in the page and on the map', () => {
  expect(EXAMPLES.length).toBeGreaterThan(300);
  for (const [score, points, counts, shown] of EXAMPLES) {
    expect(withPoints(score, points, counts)).toBe(shown);
    const area = { buildings_score: score, homes_score: 7, ...shopProperties(counts) };
    expect(scoreOf(area, 'buildings', points)).toBe(shown);
    const { value } = createExpression(scoreExpression('buildings', points), { type: 'number' });
    expect(value.evaluate({ zoom: 10 }, { properties: area })).toBe(shown);
  }
});

it('leaves the model alone for homes and without points', () => {
  const area = { buildings_score: 50, homes_score: 7, ...shopProperties([3, 0, 0, 0]) };
  expect([scoreOf(area, 'homes', FIRST), scoreOf(area, 'buildings', null), scoreOf(area, 'buildings', FIRST)]).toEqual([7, 50, 56]);
  expect(scoreExpression('homes', FIRST)).toEqual(['get', 'homes_score']);
  expect(scoreExpression('buildings', null)).toEqual(['get', 'buildings_score']);
});

it('has the kinds, first points and limits of the committed file', () => {
  const file = read('public/data/uk-risk/shops-1/types.json');
  expect(file.types.map(({ id }) => id)).toEqual(SHOPS.map(({ id }) => id));
  expect(file.types.map(({ points }) => points)).toEqual(FIRST);
  expect({ least: file.least, most: file.most, perType: file.shops_counted_per_type, together: file.most_together }).toEqual(LIMITS);
});

it('reads and writes the points in the link', () => {
  expect(parsePoints(formatPoints([-5, 0, 2, 5]))).toEqual([-5, 0, 2, 5]);
  for (const wrong of [null, '', '2,2,2', '6,0,0,0', '2,2,2,2,2', '-0,1,1,1', '1.5,0,0,0']) expect(parsePoints(wrong)).toBeNull();
  expect(formatPoints(null)).toBeNull();
});

it('puts shops and points in words', () => {
  expect(shopsText(shopProperties([1, 2, 0, 1]))).toBe('1\u00a0vape shop, 2\u00a0phone shops and 1\u00a0firework seller');
  expect(shopsText(shopProperties(undefined))).toBe('');
  expect([3, 0, -4].map(signed)).toEqual(['+3', '0', '\u22124']);
});
