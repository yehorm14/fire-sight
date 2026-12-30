const SERVICE = 'https://environment.data.gov.uk/flood-monitoring/id';
export const LIST_URL = `${SERVICE}/floods`;
export const areaUrl = (code) => `${SERVICE}/floodAreas/${code}/polygon`;

/** The three levels in force, in the agency's words. Its fourth says that a warning has ended, so it is left out. */
export const LEVELS = [
  { level: 1, name: 'Severe flood warning', many: 'Severe flood warnings', means: 'danger to life, act now', color: '#b5007a', radius: 12 },
  { level: 2, name: 'Flood warning', many: 'Flood warnings', means: 'flooding is expected, act now', color: '#ff8a1f', radius: 9.5 },
  { level: 3, name: 'Flood alert', many: 'Flood alerts', means: 'flooding is possible, be prepared', color: '#ffd23f', radius: 7.5 },
];
export const levelOf = (level) => LEVELS.find((item) => item.level === level);

const CODE = /^[A-Za-z0-9_-]{4,30}$/;
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * The warnings in force, the most severe first, or null when the answer is not a list. `areas` says where each is: one
 * that is newer than that file has no place, and is only listed.
 */
export function warningsOf(answer, areas) {
  if (!Array.isArray(answer?.items)) return null;
  const places = areas?.areas ?? {};
  return answer.items.filter((item) => levelOf(item?.severityLevel) && CODE.test(item.floodAreaID)).map((item) => ({
    code: item.floodAreaID,
    level: item.severityLevel,
    name: text(item.description) || item.floodAreaID,
    water: text(item.floodArea?.riverOrSea),
    county: text(item.floodArea?.county),
    message: text(item.message),
    changed: text(item.timeMessageChanged),
    at: Object.hasOwn(places, item.floodAreaID) ? places[item.floodAreaID] : null,
  })).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

export const warningShapes = (list) => ({
  type: 'FeatureCollection',
  features: list.filter(({ at }) => at).map(({ code, level, name, at }) => (
    { type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: { code, level, name } }
  )),
});

/** "29 December, 08:52" of "2026-12-29T08:52:00". The service gives no time zone, so none is worked out. */
export function changedLabel(changed) {
  const [, year, month, day, time] = /^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)/.exec(changed) ?? [];
  return time ? `${new Date(year, month - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${time}` : null;
}
