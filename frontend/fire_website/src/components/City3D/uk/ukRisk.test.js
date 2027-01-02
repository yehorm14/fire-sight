import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import {
  AREA_BANDS, COUNCIL_BANDS, NATIONS, areaBox, bandColor, bandOf, councilAreas, councilAt, councilIndex, councilShapes, councilsAt,
  councilsInView, countLabel, exactOutlines, formatPlace, keyOf, parsePlace, withOutlines,
} from './ukRisk';

const ROOT = 'public/data/uk-risk';
const read = (path) => JSON.parse(readFileSync(`${ROOT}/${path}`, 'utf8'));
const { release } = read('current.json');
const councils = councilIndex(Object.fromEntries(NATIONS.map(({ id }) => [id, read(`${release}/${id}/councils.json`)])));
const outlines = read('shapes-1/councils.json');
const shapes = councilShapes(outlines, councils);

describe('the committed release', () => {
  it('has an outline for each council and a council for each outline', () => {
    expect(councils.size).toBe(361);
    expect(shapes.features.map(({ properties }) => properties.council).sort()).toEqual([...councils.keys()].sort());
    expect(outlines.features).toHaveLength(361);
  });

  it('calls a council what people call it', () => {
    expect(['E06000023', 'E06000019', 'S12000036'].map((code) => councils.get(code).name)).toEqual(['Bristol', 'Herefordshire', 'City of Edinburgh']);
    expect([...councils.values()].filter(({ name }) => /, (City|County) of/.test(name))).toEqual([]);
  });

  it('joins the numbers of every council to its areas', () => {
    let areas = 0;
    for (const { code, nation } of councils.values()) {
      const joined = councilAreas(code, read(`${release}/${nation}/${code}.json`), read(`shapes-1/${nation}/${code}.json`));
      expect(joined).toHaveLength(councils.get(code).areas);
      for (const { properties } of joined) {
        if (!(bandOf(AREA_BANDS, properties.homes_score) && bandOf(AREA_BANDS, properties.buildings_score))) throw new Error(properties.area);
      }
      areas += joined.length;
    }
    expect(areas).toBe(43_494);
  });

  it('holds the words the page shows for each nation', () => {
    const { nations, forecast_year: year } = read(`${release}/manifest.json`);
    expect(year).toMatch(/^\d{4}\/\d{2}$/);
    for (const { id } of NATIONS) {
      expect(nations[id].rests_on).toBeTruthy();
      for (const measure of ['homes', 'buildings']) expect(nations[id].accuracy[measure]).toMatchObject({ what: expect.any(String), tested_on: expect.any(String) });
    }
  });

  it('finds the council under a point, and none at sea', () => {
    expect(councils.get(councilAt([-1.549, 53.801], shapes, councils)).name).toBe('Leeds');
    expect(councils.get(councilAt([-4.25, 55.86], shapes, councils)).name).toBe('Glasgow City');
    expect(councils.get(councilAt([-5.93, 54.597], shapes, councils)).name).toBe('Belfast');
    expect(councilAt([2, 55], shapes, councils)).toBeNull();
  });

  it('looks for a place in the next council too where it lies close to the line, which is a simple one', () => {
    const names = (point) => councilsAt(point, shapes, councils).map((code) => councils.get(code).name);
    expect(names([-1.549, 53.801])).toEqual(['Leeds']);
    expect(names([-1.4259, 53.9285])).toEqual(['North Yorkshire', 'Leeds']);
    expect(names([2, 55])).toEqual([]);
  });

  it('has an exact outline for every small area, near the simple one', () => {
    let far = 0;
    for (const { code, nation } of councils.values()) {
      const simple = read(`shapes-1/${nation}/${code}.json`).features;
      const exact = exactOutlines(read(`shapes-near-1/${nation}/${code}.json`));
      expect(Object.keys(exact)).toEqual(simple.map(({ id }) => id));
      far = Math.max(far, ...areaBox({ geometry: exact[simple[0].id] }).map((side, at) => Math.abs(side - areaBox(simple[0])[at])));
    }
    expect(far).toBeLessThan(0.05);
  });

  it('draws the councils in view, nearest first, up to a limit', () => {
    const view = { box: [-1.8, 53.7, -1.3, 53.9], centre: [-1.549, 53.801] };
    const codes = councilsInView(councils, view, 60);
    expect(councils.get(codes[0]).name).toBe('Leeds');
    expect(codes).not.toContain('S12000049');
    expect(councilsInView(councils, { box: [-9, 49, 3, 61], centre: view.centre }, 60)).toHaveLength(60);
  });
});

it('refuses numbers that do not belong to the outlines', () => {
  const table = { columns: ['area', 'name'], rows: [['A', 'One']] };
  expect(() => councilAreas('X', table, { features: [{ id: 'B' }] })).toThrow('do not match');
  expect(() => councilAreas('X', table, { features: [] })).toThrow('do not match');
});

it('unpacks the exact outlines, and puts them in place of the simple ones', () => {
  const outlines = exactOutlines({ steps: 10, areas: {
    A: [[[0, 500, 10, 0, 0, 10, -10, 0]]],
    B: [[[0, 510, 40, 0, 0, 40, -40, 0], [10, 520, 10, 0, 0, 10]], [[90, 500, 1, 0, 0, 1]]],
  } });
  expect(outlines.A).toEqual({ type: 'Polygon', coordinates: [[[0, 50], [1, 50], [1, 51], [0, 51], [0, 50]]] });
  expect(outlines.B.type).toBe('MultiPolygon');
  expect(outlines.B.coordinates.map((rings) => rings.length)).toEqual([2, 1]);
  expect(outlines.B.coordinates[0][1]).toEqual([[1, 52], [2, 52], [2, 53], [1, 52]]);
  const areas = ['A', 'C'].map((area) => ({ type: 'Feature', geometry: 'simple', properties: { area } }));
  expect(withOutlines(areas, outlines)).toEqual([{ ...areas[0], geometry: outlines.A }, areas[1]]);
  expect(withOutlines(areas, undefined)).toBe(areas);
});

it('colours the map as the key says', () => {
  for (const nightMode of [false, true]) {
    for (const list of [AREA_BANDS, COUNCIL_BANDS]) {
      const { value: expression } = createExpression(bandColor(list, 'n', nightMode), { type: 'string' });
      const key = keyOf(list, nightMode);
      for (const n of [0, 4, 5, 10, 20, 49, 50, 74, 75, 89, 90, 100]) {
        expect(expression.evaluate({ zoom: 9 }, { properties: { n } })).toBe(key.find(({ id }) => id === bandOf(list, n).id).color);
      }
    }
  }
  expect(bandOf(AREA_BANDS, undefined)).toBeNull();
  expect(bandOf(AREA_BANDS, null)).toBeNull();
});

it('reads and writes the place in the link', () => {
  expect(parsePlace('E08000035')).toEqual({ council: 'E08000035', area: null });
  expect(parsePlace(formatPlace('N09000003', 'N21000181'))).toEqual({ council: 'N09000003', area: 'N21000181' });
  expect(parsePlace(null)).toEqual({ council: null, area: null });
  expect(parsePlace('Leeds')).toEqual({ council: null, area: null });
});

it('never says that no fire is expected', () => {
  expect([0, 0.04, 0.1, 1.06, 9.94, 10.4, 1234.5].map(countLabel)).toEqual(['fewer than 0.1', 'fewer than 0.1', '0.1', '1.1', '9.9', '10', '1,235']);
});

it('frames an area of several parts', () => {
  const square = (x, y) => [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y]]];
  expect(areaBox({ geometry: { type: 'MultiPolygon', coordinates: [square(0, 0), square(5, 3)] } })).toEqual([0, 0, 6, 4]);
});

it('has no council file that no council names', () => {
  for (const { id } of NATIONS) {
    for (const file of readdirSync(`${ROOT}/shapes-1/${id}`)) expect(councils.has(file.replace('.json', ''))).toBe(true);
    expect(existsSync(`${ROOT}/${release}/${id}/councils.json`)).toBe(true);
  }
});
