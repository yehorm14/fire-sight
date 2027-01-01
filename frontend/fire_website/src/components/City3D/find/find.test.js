import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { councilIndex } from '../uk/ukRisk';
import { findPlaces, readPlaces } from './find';

const cities = [{ name: 'Leeds' }, { name: 'Leicester' }, { name: 'Newcastle' }, { name: 'York' }];
const councils = new Map([
  ['E08000035', { code: 'E08000035', name: 'Leeds', nation: 'england' }],
  ['E07000134', { code: 'E07000134', name: 'North West Leicestershire', nation: 'england' }],
  ['E06000014', { code: 'E06000014', name: 'York', nation: 'england' }],
  ['S12000036', { code: 'S12000036', name: 'City of Edinburgh', nation: 'scotland' }],
  ['W06000011', { code: 'W06000011', name: 'Swansea', nation: 'wales' }],
]);
const wards = [{ id: 'S13002976', name: 'Calton' }, { id: 'S13002967', name: 'Linn' }];
const named = (found) => found.map(({ kind, name }) => `${kind} ${name}`);

describe('findPlaces', () => {
  it('finds nothing for fewer than three letters', () => {
    expect(findPlaces(' le ', { cities, councils, wards })).toEqual([]);
  });

  it('puts the names that begin with what was typed first, whatever their case', () => {
    expect(named(findPlaces('LEI', { cities, councils, wards }))).toEqual(['city Leicester', 'council North West Leicestershire']);
  });

  it('lists a city once where its council has the same name', () => {
    expect(named(findPlaces('leeds', { cities, councils, wards }))).toEqual(['city Leeds']);
    expect(named(findPlaces('york', { cities, councils, wards }))).toEqual(['city York']);
  });

  it('says of a council which nation it is in, and of a ward that it is in Glasgow', () => {
    expect(findPlaces('edinb', { cities, councils, wards })).toEqual([{ kind: 'council', name: 'City of Edinburgh', code: 'S12000036', note: 'council area, Scotland' }]);
    expect(findPlaces('calt', { cities, councils, wards })).toEqual([{ kind: 'ward', name: 'Calton', id: 'S13002976', note: 'ward of Glasgow' }]);
    expect(findPlaces('swan', { cities, councils, wards })[0].note).toBe('council area, Wales');
  });

  it('keeps the city itself with its camera', () => {
    const [found] = findPlaces('newc', { cities, councils, wards });
    expect(found).toEqual({ kind: 'city', name: 'Newcastle', place: cities[2], note: 'city' });
  });

  it.each([['st helens', 'St. Helens'], ['St. Helens', 'St. Helens'], ['kings lynn', "King's Lynn and West Norfolk"], ['stoke on trent', 'Stoke-on-Trent'], ['bristol city', 'Bristol'], ['herefordshire county', 'Herefordshire']])(
    'finds the council for %s, however its dots, commas, hyphens and apostrophes are written', (typed, name) => {
      const england = JSON.parse(readFileSync('public/data/uk-risk/2026-27.1/england/councils.json', 'utf8'));
      const found = findPlaces(typed, { cities, councils: councilIndex({ england, scotland: [], wales: [], northern_ireland: [] }), wards });
      expect(found[0]).toMatchObject({ kind: 'council', name });
    },
  );

  it('works before the councils and the wards have come', () => {
    expect(named(findPlaces('york', { cities, councils: null, wards: null }))).toEqual(['city York']);
  });

  it('stops at the most it was asked for', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `Newtown ${i}` }));
    expect(findPlaces('newt', { cities: many, councils, wards }, 4)).toHaveLength(4);
  });
});

describe('findPlaces with the towns and wards of Great Britain', () => {
  const leeds = { name: 'Leeds', camera: { center: [-1.5479, 53.7974], zoom: 11.8 } };
  const list = (rows) => Object.fromEntries(['name', 'other', 'council', 'west', 'south', 'wide', 'high'].map((column, at) => [column, rows.map((row) => row[at])]));
  const places = readPlaces({
    councils: ['E08000035', 'W06000011', 'E06000014', 'E00000000'],
    towns: list([
      ['Leeds', '', 0, -1700, 53700, 300, 200], ['York', '', 2, -1150, 53900, 100, 100], ['Otley', '', 0, -1720, 53895, 50, 20],
      ['Leeds', '', 3, 600, 51240, 10, 10], ['Mumbles', 'Y Mwmbwls', 1, -4020, 51560, 40, 20], ['Farotley', '', 3, 0, 52000, 10, 10],
    ]),
    wards: list([['Otley and Yeadon', '', 0, -1750, 53850, 90, 70], ['Headingley & Hyde Park', '', 0, -1600, 53810, 30, 20]]),
  });
  const find = (typed) => findPlaces(typed, { cities: [leeds], councils, wards, places });

  it('finds a town and a ward, and says which council they are in', () => {
    expect(find('otley').map(({ name, note }) => `${name}, ${note}`)).toEqual(['Otley, in Leeds', 'Otley and Yeadon, ward of Leeds', 'Farotley, town or village']);
  });

  it('frames the place, and no closer than a kilometre or two for a hamlet', () => {
    const [[west, south], [east, north]] = find('otley')[0].place.camera.bounds;
    expect([west, south, east, north].map((side) => Number(side.toFixed(3)))).toEqual([-1.72, 53.895, -1.67, 53.915]);
    const [small] = find('farotley');
    expect(small.place.camera.bounds[1][0] - small.place.camera.bounds[0][0]).toBeCloseTo(0.03);
    expect((small.place.camera.bounds[1][0] + small.place.camera.bounds[0][0]) / 2).toBeCloseTo(0.005);
  });

  it('reads "&" as "and"', () => {
    expect(['headingley and hyde', 'headingley & hyde'].map((typed) => find(typed)[0]?.name)).toEqual(['Headingley & Hyde Park', 'Headingley & Hyde Park']);
  });

  it('finds a town by its other name', () => {
    expect(find('mwmbwls')).toMatchObject([{ name: 'Mumbles (Y Mwmbwls)', note: 'in Swansea' }]);
  });

  it('lists a town once where a city or its council has the same name, but keeps one of that name elsewhere', () => {
    expect(find('leeds').map(({ kind, note }) => `${kind}: ${note}`)).toEqual(['city: city', 'town: town or village']);
    expect(find('york').map(({ kind }) => kind)).toEqual(['council']);
  });

  it('puts a name that begins a later word before one that only holds the letters', () => {
    expect(find('yea')[0].name).toBe('Otley and Yeadon');
    const both = readPlaces({ councils: ['E08000035'], towns: list([['Nohyde', '', 0, 0, 0, 1, 1]]), wards: list([['Headingley and Hyde Park', '', 0, 0, 0, 1, 1]]) });
    expect(findPlaces('hyde', { cities, councils, wards, places: both }).map(({ name }) => name)).toEqual(['Headingley and Hyde Park', 'Nohyde']);
  });
});
