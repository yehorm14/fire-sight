import { expect, it } from 'vitest';
import { firesLayer, wardColorExpression } from './firesLayer';

it('names every stripe image a forecast year can ask for, by day and by night', () => {
  const asked = [false, true].flatMap((night) => wardColorExpression({ year: '2026/2027' }, night, (fill) => 'stripe-' + fill)
    .filter((item) => typeof item === 'string' && item.startsWith('stripe-')));
  expect(asked.length).toBeGreaterThan(0);
  expect([...firesLayer.imageIds].sort()).toEqual([...new Set(asked)].sort());
});
