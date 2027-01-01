import { describe, expect, it } from 'vitest';
import { councilYears, formatLink, furthestOff, hundredths, missOf, parseLink, verdict } from './record';

describe('the link of the page', () => {
  it('opens as asked and comes back the same', () => {
    const asked = { nation: 'scotland', kind: 'buildings', year: '2023/24', council: 'S12000049' };
    expect(parseLink(formatLink(asked))).toEqual(asked);
  });

  it('opens on homes in England when it asks for something unknown', () => {
    expect(parseLink('?nation=wales&fires=cars')).toEqual({ nation: 'england', kind: 'homes', year: null, council: null });
  });
});

it('deals out exactly a hundred dots, each group within one of its share', () => {
  for (const values of [[1, 1, 1], [1029, 1352, 1579, 1822, 1994, 2320, 2770, 3215, 4086, 6005], [0, 0, 7]]) {
    const dots = hundredths(values);
    const total = values.reduce((a, b) => a + b);
    expect(dots.reduce((a, b) => a + b)).toBe(100);
    dots.forEach((count, at) => expect(Math.abs(count - (values[at] / total) * 100)).toBeLessThan(1));
  }
});

it('never calls a tie or a loss a win', () => {
  expect(verdict({ top_tenth: 0.3991, past_fires_alone: 0.4003 })).toMatch(/no better/);
  expect(verdict({ top_tenth: 0.4, past_fires_alone: 0.4 })).toMatch(/no better/);
  expect(verdict({ top_tenth: 0.2294, past_fires_alone: 0.2172 })).toMatch(/only a little: 1\.2 more/);
  expect(verdict({ top_tenth: 0.45, past_fires_alone: 0.411 })).toMatch(/fires: 3\.9 more/);
});

it('says which way a total missed', () => {
  expect(missOf(1897, 1542)).toBe('23% too high');
  expect(missOf(6075, 7439)).toBe('18% too low');
  expect(missOf(25587, 25464)).toBe('right within 1%');
});

describe('a council', () => {
  const data = {
    years: ['2024/25', '2025/26'],
    councils: [
      { code: 'big', name: 'Big', homes: [[700, 611, 795, 778, 90], [700, 611, 795, 720, 90]] },
      { code: 'small', name: 'Small', homes: [[40, 28, 51, 40, 8], [40, 28, 51, 69, 9]] },
    ],
  };

  it('is inside its range up to and with both ends', () => {
    const [council] = data.councils;
    const ends = { ...data, years: ['a', 'b', 'c'] };
    const rows = councilYears(ends, { ...council, homes: [[5, 3, 8, 3, 0], [5, 3, 8, 8, 0], [5, 3, 8, 9, 0]] }, 'homes');
    expect(rows.map(({ inside }) => inside)).toEqual([true, true, false]);
  });

  it('is furthest off by its miss for its size', () => {
    expect(furthestOff(data, 'homes', 0).map(({ code }) => code)).toEqual(['big', 'small']);
    expect(furthestOff(data, 'homes', 1).map(({ code }) => code)).toEqual(['small', 'big']);
  });
});
