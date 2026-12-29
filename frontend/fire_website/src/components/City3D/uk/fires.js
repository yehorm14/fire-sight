/** The fires counted by year (`history-1` of docs/UK_RISK.md) for one area, or for a whole council without one. */
export function firesByYear({ years, areas }, measure, area = null) {
  const kind = measure === 'homes' ? 0 : 1;
  const rows = (area ? [areas[area]] : Object.values(areas)).filter(Boolean);
  return years.map((year, at) => ({ year, fires: rows.reduce((sum, counts) => sum + counts[kind][at], 0) }));
}

/** Nations that publish their fires by small area. */
export const COUNTED = ['england', 'scotland'];
