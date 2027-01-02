import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POSTCODE_AREAS, postcodeAt, readPostcode } from './postcode';

describe('readPostcode', () => {
  it.each([
    ['LS2 9JT', 'LS2 9JT'], ['ls29jt', 'LS2 9JT'], [' sw1a  0aa ', 'SW1A 0AA'], ['M1 1AE', 'M1 1AE'], ['EC1A1BB', 'EC1A 1BB'],
  ])('reads %s', (typed, text) => {
    expect(readPostcode(typed)).toMatchObject({ text, whole: true });
  });

  it('takes it apart into what its file is sorted by', () => {
    expect(readPostcode('sw1a0aa')).toEqual({ letters: 'SW', district: '1A', inward: '0AA', text: 'SW1A 0AA', whole: true });
  });

  it.each(['LS2', 'LS2 9', 'LS2 9J', 'sw1a', 'M1'])('knows the beginning of one in %s', (typed) => {
    expect(readPostcode(typed)).toMatchObject({ whole: false });
  });

  it.each(['Leeds', 'High Street', 'M', 'Calton', '12 Church Street', 'A1 motorway', ''])('does not take %s for one', (typed) => {
    expect(readPostcode(typed)).toBeNull();
  });
});

describe('postcodeAt', () => {
  const file = { 6: { at: [-1.56, 53.82], in: { E08000035: { E01011264: '1AA0000001AB00100C', E01011265: '2XY00A001' } } } };

  it('gives the place, the council and the small area', () => {
    const { at, council, area } = postcodeAt(file, readPostcode('LS6 1AB'));
    expect(at[0]).toBeCloseTo(-1.5599, 4);
    expect(at[1]).toBeCloseTo(53.8212, 4);
    expect([council, area]).toEqual(['E08000035', 'E01011264']);
    expect(postcodeAt(file, readPostcode('LS6 2XY')).area).toBe('E01011265');
  });

  it('is null for one that is not in use, in this district or any', () => {
    expect(postcodeAt(file, readPostcode('LS6 9ZZ'))).toBeNull();
    expect(postcodeAt(file, readPostcode('LS7 1AA'))).toBeNull();
  });

  it('does not find a code that only lies across two of them', () => {
    expect(postcodeAt({ 6: { at: [0, 0], in: { E08000035: { E01011264: '1AA0010011AB001001' } } } }, readPostcode('LS6 0AA'))).toBeNull();
  });
});

it('asks only for files that there are', () => {
  const files = readdirSync('public/data/find/postcodes').map((name) => name.replace('.json', ''));
  expect([...POSTCODE_AREAS].sort()).toEqual(files.sort());
  expect(postcodeAt(JSON.parse(readFileSync('public/data/find/postcodes/LS.json', 'utf8')), readPostcode('LS2 9JT'))).toMatchObject({ council: 'E08000035' });
});
