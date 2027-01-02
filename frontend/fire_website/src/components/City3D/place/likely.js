import { nationName } from '../uk/ukRisk';

/** A year's expected fires as people count them: "About 7 in ten years" for 0.72. */
export function rateText(expected) {
  if (expected < 0.095) return 'Fewer than 1 in ten years';
  if (expected < 0.95) return `About ${Math.round(expected * 10)} in ten years`;
  return `About ${expected < 10 ? expected.toFixed(1) : Math.round(expected).toLocaleString('en-GB')} a year`;
}

/** A score is the share of a nation's areas that expect fewer fires, in percent. */
export function rankText(score, nation) {
  const areas = `small areas of ${nationName(nation)}.`;
  if (score < 1 || score > 99) return `${score < 1 ? 'Fewer' : 'More'} than in nearly every small area of ${nationName(nation)}.`;
  return score < 50 ? `Fewer than in ${100 - score} of every 100 ${areas}` : `More than in ${score} of every 100 ${areas}`;
}

export const rangeText = (low, high) => (high === 0 ? 'most likely none' : low === high ? `likely ${low}` : `likely ${low} to ${high}`);

export const roundHundred = (people) => Math.max(100, Math.round(people / 100) * 100).toLocaleString('en-GB');
