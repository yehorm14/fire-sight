import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { boxOf } from '../shape';
import { LEVELS, LEVEL_SKIN_M, isLondon, levelOf, levelFinder, readBorough } from './london';

const ROOT = 'public/data/uk-risk-buildings';
const read = (path) => JSON.parse(readFileSync(`${ROOT}/${path}`, 'utf8'));
const { release } = read('current.json');
const CITY = 'E09000001';

const box = (west, south, east, north) => ({ type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] });
const middle = ([west, south, east, north]) => [(west + east) / 2, (south + north) / 2];
const listed = readBorough({ features: [[box(0, 0, 0.001, 0.001), 3], [box(0.002, 0, 0.003, 0.001), 1]].map(([geometry, level]) => ({ geometry, properties: { level } })) });

it('has a level for every colour, and a file for every borough', () => {
  const { levels } = read(`${release}/manifest.json`);
  for (const { level } of LEVELS) expect(levels[level]).toMatchObject({ name: expect.any(String), one_in_this_many_has_a_fire_in_a_year: expect.any(Number) });
  const files = readdirSync(`${ROOT}/${release}/london`).filter((name) => name !== 'councils.json');
  expect(files).toHaveLength(33);
  expect(files.every((name) => isLondon(name))).toBe(true);
  expect([isLondon('S12000049'), isLondon(null)]).toEqual([false, false]);
});

it("draws the street map's own shapes of listed buildings, a little larger, and no other", () => {
  const tower = { geometry: { type: 'MultiPolygon', coordinates: [box(0, 0, 0.001, 0.001), box(0.005, 0, 0.006, 0.001)].map(({ coordinates }) => coordinates) },
    properties: { render_height: 90, render_min_height: 5 } };
  const part = { geometry: box(0.0021, 0.0001, 0.0022, 0.0002), properties: { render_height: 12 } };
  const [find, boroughs] = [levelFinder(), [listed]];
  const first = find([tower, part], boroughs);
  const { features } = first;
  expect(features.map(({ properties }) => properties)).toEqual([{ level: 3, height: 90 + LEVEL_SKIN_M, base: 5 }, { level: 1, height: 12 + LEVEL_SKIN_M, base: 0 }]);
  expect(boxOf(features[0].geometry)[0]).toBeLessThan(0);
  expect(find([tower, part], boroughs)).toBe(first);
  expect(find([part], boroughs).features).toEqual([features[1]]);
  expect(find([part], []).features).toEqual([]);
});

it('finds the level of the same building, or of the whole that a picked part belongs to', () => {
  const pick = (...sides) => levelOf({ at: middle(sides), box: sides }, [listed]);
  expect(pick(0.00001, 0, 0.001, 0.00098)).toBe(3);
  expect(pick(0.0021, 0.0001, 0.0022, 0.0002)).toBe(1);
  expect(pick(0.0012, 0, 0.0018, 0.001)).toBe(0);
  expect(levelOf({ at: [0, 0], box: [0, 0, 1, 1] }, [])).toBe(0);
});

it('finds every listed building of the City of London again', () => {
  const file = read(`${release}/london/${CITY}.json`);
  const borough = readBorough(file);
  const highest = new Map();
  for (const { geometry, properties: { level } } of file.features) {
    const own = boxOf(geometry);
    highest.set(`${own}`, { own, level: Math.max(level, highest.get(`${own}`)?.level ?? 0) });
  }
  for (const { own, level } of highest.values()) expect(levelOf({ at: middle(own), box: own }, [borough])).toBe(level);
});
