/** What the page reads out of public/data/uk-risk/record-1/<nation>.json. Nothing here fetches or draws. */
export const NATIONS = [{ id: 'england', name: 'England' }, { id: 'scotland', name: 'Scotland' }];
export const KINDS = [{ id: 'homes', label: 'Homes' }, { id: 'buildings', label: 'Commercial buildings' }];
const FURTHEST = 5;

/** Scotland does not say what kind of building burned, so its second count is wider than commercial. */
export const kindsOf = (nation) => (nation === 'scotland' ? [KINDS[0], { id: 'buildings', label: 'Other buildings' }] : KINDS);
export const firesIn = (nation, kind) => (kind === 'homes' ? 'home fires' : nation === 'scotland' ? 'fires in other buildings' : 'commercial building fires');

const known = (list, id) => (list.some((item) => item.id === id) ? id : list[0].id);

/** What a link asks for. Anything unknown gives the page as it opens. */
export function parseLink(search) {
  const query = new URLSearchParams(search);
  return {
    nation: known(NATIONS, query.get('nation')), kind: known(KINDS, query.get('fires')),
    year: query.get('year'), council: query.get('council'),
  };
}

export const formatLink = ({ nation, kind, year, council }) => `?${new URLSearchParams(
  Object.entries({ nation, fires: kind, year, council }).filter(([, value]) => value),
)}`;

export const number = (value) => value.toLocaleString('en-GB');
export const inHundred = (share) => Math.round(share * 100);

/** Whole numbers that add up to 100 in the shares of `values`, so that a hundred dots can be dealt out. */
export function hundredths(values) {
  const total = values.reduce((sum, value) => sum + value, 0);
  const exact = values.map((value) => (value / total) * 100);
  const whole = exact.map(Math.floor);
  const left = 100 - whole.reduce((sum, value) => sum + value, 0);
  const next = exact.map((value, at) => [value - whole[at], at]).sort(([a], [b]) => b - a).slice(0, left);
  for (const [, at] of next) whole[at] += 1;
  return whole;
}

export const sharesOf = (values) => {
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => (value / total) * 100);
};

/** How much better than the simplest rival the ranking did in a year, in words. The margin is in fires of every hundred. */
export function verdict({ top_tenth: ours, past_fires_alone: past }) {
  const margin = (ours - past) * 100;
  if (margin < 0.05) return 'It did no better than a list of areas by their past fires.';
  const size = `${margin.toFixed(1)} more in every hundred`;
  return margin < 3
    ? `It did better than a list of areas by their past fires, but only a little: ${size}.`
    : `It did better than a list of areas by their past fires: ${size}.`;
}

/** The forecast of a total against the real one, in words. */
export function missOf(forecast, fires) {
  const miss = Math.round((forecast / fires - 1) * 100);
  return miss === 0 ? 'right within 1%' : `${Math.abs(miss)}% too ${miss > 0 ? 'high' : 'low'}`;
}

const rowOf = ([forecast, low, high, fires, topFires]) => ({ forecast, low, high, fires, topFires, inside: fires >= low && fires <= high });
export const councilYears = (data, council, kind) => data.years.map((year, at) => ({ year, ...rowOf(council[kind][at]) }));

/** The councils that strayed furthest in a year, for their size: a miss of 20 is large for 40 fires and small for 700. */
export function furthestOff(data, kind, at) {
  const strayed = ({ forecast, fires }) => Math.abs(fires - forecast) / Math.sqrt(forecast);
  return data.councils.map((council) => ({ code: council.code, name: council.name, ...rowOf(council[kind][at]) }))
    .sort((a, b) => strayed(b) - strayed(a)).slice(0, FURTHEST);
}
