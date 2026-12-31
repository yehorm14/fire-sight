import { expect, it } from 'vitest';
import { CITIES } from './cities';

/** Cities with city status by the residents of their council in mid-2025 (ONS, Nomis table NM_2002_1). London is all its boroughs. */
const LARGEST = ['London', 'Birmingham', 'Leeds', 'Glasgow', 'Manchester', 'Sheffield', 'Bradford', 'Edinburgh', 'Liverpool', 'Bristol', 'Leicester', 'Cardiff',
  'Wakefield', 'Coventry', 'Belfast', 'Nottingham', 'Doncaster', 'Newcastle', 'Milton Keynes', 'Salford', 'Sunderland', 'Brighton', 'Wolverhampton', 'Derby',
  'Hull', 'Stoke-on-Trent', 'Plymouth', 'Southampton', 'Swansea', 'Aberdeen'];

it('has the 30 largest cities of the UK, each with its centre inside its box', () => {
  const names = CITIES.map(({ name }) => name);
  expect(LARGEST.filter((name) => !names.includes(name))).toEqual([]);
  expect(new Set(CITIES.map(({ id }) => id)).size).toBe(CITIES.length);
  for (const { id, box: [west, south, east, north], centre: [lon, lat] } of CITIES) {
    expect(lon > west && lon < east && lat > south && lat < north, id).toBe(true);
  }
});
