// Measured baseline score contributions (#141): each entry is a component's share
// of the 0–100 vulnerability score in points. Older or sample data only has
// driver names, so fall back to those.
function isContribution(item) {
  return typeof item?.component === 'string' && Number.isFinite(item.points) && item.points > 0;
}

export function contributionLabels(item, limit = 3) {
  const contributions = item?.score_contributions;
  if (Array.isArray(contributions) && contributions.length && contributions.every(isContribution)) {
    return contributions.slice(0, limit).map(({ component, points }) => `${component} ${points.toFixed(1)} points`);
  }
  const drivers = item?.drivers;
  return Array.isArray(drivers) && drivers.every((driver) => typeof driver === 'string') ? drivers : [];
}
