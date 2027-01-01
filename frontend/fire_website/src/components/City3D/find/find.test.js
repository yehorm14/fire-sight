import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findPlaces, looksLikePostcode } from './find';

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

  it.each([['st helens', 'St. Helens'], ['St. Helens', 'St. Helens'], ['kings lynn', "King's Lynn and West Norfolk"], ['stoke on trent', 'Stoke-on-Trent'], ['bristol city', 'Bristol, City of']])(
    'finds the council for %s, however its dots, commas, hyphens and apostrophes are written', (typed, name) => {
      const england = JSON.parse(readFileSync('public/data/uk-risk/2026-27.1/england/councils.json', 'utf8'));
      const found = findPlaces(typed, { cities, councils: new Map((england.councils ?? england).map((council) => [council.code, { ...council, nation: 'england' }])), wards });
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

describe('looksLikePostcode', () => {
  it.each(['G12 8QQ', 'g128qq', 'SW1A 1AA', 'M1', 'LS6', 'EH1 1'])('takes %s for a postcode', (typed) => {
    expect(looksLikePostcode(typed)).toBe(true);
  });

  it.each(['Leeds', 'High Street', 'M', 'Calton', '12 Church Street'])('does not take %s for one', (typed) => {
    expect(looksLikePostcode(typed)).toBe(false);
  });
});
