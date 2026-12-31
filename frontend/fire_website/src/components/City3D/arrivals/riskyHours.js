/** hours.json and hours-england.json of docs/ARRIVALS.md: a nation's home fires and the deaths in them, by the hour. */
const BUSY_HOURS = 4;
/** While most people sleep. */
export const NIGHT = [0, 8];

const sum = (values) => values.reduce((total, value) => total + value, 0);

/** What the 24 numbers say: the busiest hours, and how much worse a fire at night is. */
export function hourFacts({ fires, deaths }) {
  const window = (from) => sum(Array.from({ length: BUSY_HOURS }, (_, i) => fires[(from + i) % 24]));
  const busiest = fires.map((_, from) => from).reduce((best, from) => (window(from) > window(best) ? from : best));
  const night = (values) => sum(values.slice(...NIGHT));
  const rate = (killed, burned) => killed / burned;
  return {
    busiest: [busiest, (busiest + BUSY_HOURS) % 24],
    busiestShare: Math.round((window(busiest) / sum(fires)) * 100),
    nightFires: Math.round((night(fires) / sum(fires)) * 100),
    nightDeaths: Math.round((night(deaths) / sum(deaths)) * 100),
    nightTimes: rate(night(deaths), night(fires)) / rate(sum(deaths) - night(deaths), sum(fires) - night(fires)),
  };
}
