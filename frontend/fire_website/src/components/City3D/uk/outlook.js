import { hold } from './mapData';
import { MEASURES, bands } from './ukRisk';

/** The years after the forecast in use (docs/UK_RISK.md, "Years ahead"), as the page uses them. Nothing here fetches. */
export const AHEAD = [5, 10, 15, 20];
export const isAhead = (text) => AHEAD.map(String).includes(text);

/** An area's chance of being in the riskiest tenth of its nation by then, in percent. The mean of a nation is 10. */
export const CHANCE_BANDS = bands([[50, '50% or more'], [25, '25–49%'], [10, '10–24%'], [0, '0–9%']]);

/** What colours the map: an area's chance, or the share of a council's areas expected in the riskiest tenth. */
export const chanceOf = (measure, years) => `${measure}_ahead_${years}`;

const kindAt = (measure) => MEASURES.findIndex(({ id }) => id === measure);
const named = ([expected, low, high, chance]) => ({ expected, low, high, chance: Math.round(chance) });

/** { expected, low, high, chance } of one area. Its file holds a list for each measure, and in it one for each of AHEAD. */
export const areaAhead = (areas, area, measure, years) => (areas?.[area] ? named(areas[area][kindAt(measure)][AHEAD.indexOf(years)]) : null);
/** The same of a council, whose `chance` is the share of its areas expected in the riskiest tenth. */
export const councilAhead = (councils, council, measure, years) => (councils?.[council] ? named(councils[council][measure][AHEAD.indexOf(years)]) : null);

const chances = (figures) => Object.fromEntries(MEASURES.flatMap(({ id }) => AHEAD.map((years) => [chanceOf(id, years), figures(id, years).chance])));

const joined = new WeakMap();
/** A council's areas with their chances, so that another year only repaints the map. The same list each time. */
export function withChances(features, areas) {
  if (!joined.has(features)) joined.set(features, features.map((feature) => {
    const { area } = feature.properties;
    if (!areas[area]) throw new Error(`The years ahead of ${area} are missing.`);
    return { ...feature, properties: { ...feature.properties, ...chances((measure, years) => areaAhead(areas, area, measure, years)) } };
  }));
  return joined.get(features);
}

/** The address of the council outlines with the chances of their areas. */
export const councilsAheadUrl = (shapes, councils) => hold('councils-ahead', {
  ...shapes,
  features: shapes.features.map((feature) => {
    const { council } = feature.properties;
    return { ...feature, properties: { ...feature.properties, ...chances((measure, years) => councilAhead(councils, council, measure, years)) } };
  }),
});

/** "2036/37" for the tenth year after "2026/27". */
export function yearAhead(forecastYear, years) {
  const start = Number(forecastYear.slice(0, 4)) + years;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}
