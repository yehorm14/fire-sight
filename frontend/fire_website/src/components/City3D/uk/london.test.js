import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LEVELS, LEVEL_SKIN_M, isLondon, levelOf, readBorough } from './london';

const ROOT = 'public/data/uk-risk-buildings';
const read = (path) => JSON.parse(readFileSync(`${ROOT}/${path}`, 'utf8'));
const { release } = read('current.json');
const CITY = 'E09000001';

const box = (west, south, east, north) => ({ type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] });
const building = (geometry, level, height) => ({ geometry, properties: { level, ...(height && { height }) } });
const listed = readBorough({ features: [building(box(0, 0, 0.001, 0.001), 3, 20), building(box(0.002, 0, 0.003, 0.001), 1)] });

it('has a level for every colour, and a file for every borough', () => {
  const { levels } = read(`${release}/manifest.json`);
  for (const { level } of LEVELS) expect(levels[level]).toMatchObject({ name: expect.any(String), one_in_this_many_has_a_fire_in_a_year: expect.any(Number) });
  const files = readdirSync(`${ROOT}/${release}/london`).filter((name) => name !== 'councils.json');
  expect(files).toHaveLength(33);
  expect(files.every((name) => isLondon(name))).toBe(true);
  expect([isLondon('S12000049'), isLondon(null)]).toEqual([false, false]);
});

it('draws a listed building a little larger, and one without a height as the street map does', () => {
  expect(listed.shapes.map(({ properties }) => properties)).toEqual([{ level: 3, height: 20 + LEVEL_SKIN_M }, { level: 1, height: 5 + LEVEL_SKIN_M }]);
  expect(listed.shapes[0].geometry.coordinates[0][0][0]).toBeLessThan(0);
});

it('finds the level of the same building, or of the whole that a picked part belongs to', () => {
  const pick = (west, south, east, north) => levelOf({ at: [(west + east) / 2, (south + north) / 2], box: [west, south, east, north] }, listed.outlines);
  expect(pick(0.00001, 0, 0.001, 0.00098)).toBe(3);
  expect(pick(0.0021, 0.0001, 0.0022, 0.0002)).toBe(1);
  expect(pick(0.0012, 0, 0.0018, 0.001)).toBe(0);
  expect(levelOf({ at: [0, 0], box: [0, 0, 1, 1] }, [])).toBe(0);
});

it('finds every listed building of the City of London again', () => {
  const { outlines, shapes } = readBorough(read(`${release}/london/${CITY}.json`));
  expect(shapes.length).toBeGreaterThanOrEqual(outlines.length);
  for (const { box: own, level } of outlines.slice(0, 300)) {
    expect(levelOf({ at: [(own[0] + own[2]) / 2, (own[1] + own[3]) / 2], box: own }, outlines)).toBe(level);
  }
});
