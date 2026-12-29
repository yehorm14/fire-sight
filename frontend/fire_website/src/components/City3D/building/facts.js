/** Above this, crews cannot easily reach a floor from outside (clause 2.14.2 of the Scottish building standards). */
export const HIGH_M = 18;
/** With fewer homes than this an average says nothing about one building, and could point at a household. */
const LEAST_HOMES = 10;

export const buildingTitle = ({ street }) => (street ? `Building near ${street}` : 'Building');

/** "33 m", or "18.4 m" where a rounded number would seem to be no more than HIGH_M. */
export const metresText = (height) => `${height > HIGH_M && Math.round(height) === HIGH_M ? height.toFixed(1) : Math.round(height)} m`;

/** "about 4 or 5 floors": floors are 3 m apart in flats and nearly 4 in offices. */
export function floorsText(height) {
  const [least, most] = [3.8, 3].map((floor) => Math.max(1, Math.round(height / floor)));
  if (least === most) return `about ${most} ${most === 1 ? 'floor' : 'floors'}`;
  return `about ${least} ${most - least === 1 ? 'or' : 'to'} ${most} floors`;
}

/** Years as people say them: 7, 35, 120. */
const roundYears = (years) => (years < 10 ? Math.max(1, Math.round(years)) : years < 100 ? Math.round(years / 5) * 5 : Math.round(years / 10) * 10);

/** A number beside an average, in words: "1.6 times the average for". */
export function comparison(ratio) {
  if (ratio >= 1.95) return `${ratio < 9.5 ? ratio.toFixed(1).replace('.0', '') : Math.round(ratio)} times the average for`;
  if (ratio >= 1.15) return `${Math.round((ratio - 1) * 20) * 5}% above the average for`;
  if (ratio <= 0.85) return `${Math.round((1 - ratio) * 20) * 5}% below the average for`;
  return 'close to the average for';
}

/**
 * Home fires where the building stands. `counts` is the council's { area: [people, homes] }.
 * `perThousand` is a year's expected fires per 1,000 homes of the area, `comparison` puts it beside the whole council.
 */
export function areaFires(area, council, counts) {
  const [people, homes] = counts?.[area?.area] ?? [];
  if (!homes) return null;
  const all = Object.values(counts).reduce((sum, [, count]) => sum + count, 0);
  const rate = area.homes_expected / homes;
  return { rate, perThousand: rate * 1000, comparison: comparison(rate / (council.homes_expected / all)), peoplePerHome: people / homes };
}

/**
 * "About one home fire every 45 years": what an average building with this many people would see in this area.
 * Never this building's own risk, and null where it holds too few homes for an average to mean anything.
 */
export function averageBlock(people, fires) {
  if (!people || !fires) return null;
  const homes = (people[0] + people[1]) / 2 / fires.peoplePerHome;
  return homes < LEAST_HOMES ? null : { homes: Math.round(homes / 5) * 5, years: roundYears(1 / (homes * fires.rate)) };
}

const USE_WORDS = {
  sleep: ['place to stay', 'places to stay'], food: ['place to eat', 'places to eat'], pub: ['bar or pub', 'bars or pubs'], shop: ['shop', 'shops'],
  health: ['health service', 'health services'], school: ['school or college', 'schools or colleges'], venue: ['public venue', 'public venues'],
  worship: ['place of worship', 'places of worship'], office: ['office', 'offices'], fuel: ['petrol station', 'petrol stations'],
};

/** "2 places to eat, 1 shop and 1 bar or pub", those where people sleep first, or '' for none. */
export function usesText(uses) {
  const words = Object.keys(USE_WORDS).filter((use) => uses[use]).map((use) => `${uses[use]}\u00a0${USE_WORDS[use][uses[use] > 1 ? 1 : 0]}`);
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('');
}
