import { hourLabel } from '../hour/useHour';

const NAMES = { cars: 'traffic', people: 'walkers' };
const percent = (share) => (share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

/** How much is on the move at the hour of `moment` against the busiest hour, or null until the files have loaded. */
export function crowdText(moving, { hour, day }) {
  const parts = Object.keys(NAMES).filter((kind) => moving[kind].fleet).map((kind) => {
    const { crowd } = moving[kind].fleet;
    return `${percent(crowd.at(day, hour) / crowd.most)} of the ${NAMES[kind]}`;
  });
  return parts.length ? `At ${hourLabel(hour)}: ${parts.join(' and ')} of the busiest hour.` : null;
}
