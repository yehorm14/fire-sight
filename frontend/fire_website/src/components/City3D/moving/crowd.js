import { hourLabel } from '../hour/useHour';

const NAMES = { cars: 'traffic', people: 'walkers' };
const percent = (share) => (share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

/** How much is on the move at the hour of `moment` against the busiest hour, in the files for what is in view, or null until they have loaded. */
export function crowdText(moving, { hour, day }) {
  const parts = Object.keys(NAMES).filter((kind) => moving[kind].crowd).map((kind) => {
    const { crowd } = moving[kind];
    return `${percent(crowd.at(day, hour) / crowd.most)} of the ${NAMES[kind]}`;
  });
  return parts.length ? `At ${hourLabel(hour)}: ${parts.join(' and ')} of the busiest hour.` : null;
}
