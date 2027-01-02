import { councilName } from '../../../councilName';
import { FORECAST_BANDS } from '../../../forecastBands';
import { wardFill } from '../fires/wardAppearance';
import { boxOf, inRing, metresToLine, polygonsOf } from '../shape';

/** The yearly risk files of docs/UK_RISK.md, as the page uses them. Nothing here fetches or knows the map. */
export const NATIONS = [
  { id: 'england', name: 'England' },
  { id: 'scotland', name: 'Scotland' },
  { id: 'wales', name: 'Wales' },
  { id: 'northern_ireland', name: 'Northern Ireland' },
];
export const nationName = (id) => NATIONS.find((nation) => nation.id === id)?.name ?? '';

export const MEASURES = [
  { id: 'homes', label: 'Homes' },
  { id: 'buildings', label: 'Commercial buildings' },
];

/** The councils have given way to their small areas at this zoom. The areas begin to show a little further out. */
export const AREAS_ZOOM = 9;
export const AREAS_FROM = 8.6;
/** A score of 90 is where the riskiest tenth of a nation's areas begins. */
const TOP_TENTH = 90;
export const RISKIEST_LISTED = 12;

/** The four reds of the ward map, from dark to pale. */
const REDS = FORECAST_BANDS.filter(({ dashed }) => !dashed);
export const bands = (steps) => steps.map(([min, label], at) => ({ id: REDS[at].id, min, label, band: REDS[at] }));
/** An area's score: its place among the areas of its nation, 0 to 100. */
export const AREA_BANDS = bands([[TOP_TENTH, '90 or more'], [75, '75–89'], [50, '50–74'], [0, '0–49']]);
/** A council's share of areas in the riskiest tenth of its nation, in percent. A nation as a whole has 10. */
export const COUNCIL_BANDS = bands([[20, '20% or more'], [10, '10–19%'], [5, '5–9%'], [0, '0–4%']]);

/** The band of a number, or null without one. */
export const bandOf = (list, value) => (Number.isFinite(value) && list.find(({ min }) => value >= min)) || null;
export const keyOf = (list, nightMode) => list.map(({ id, label, band }) => ({ id, label, color: wardFill(band, nightMode) }));

/** The colour of a London building's level, 3 to 1: the ward map's three upper steps. */
export const levelColor = (level, nightMode) => wardFill(REDS[3 - level], nightMode);

/** MapLibre's colour for a property by the bands. What does not have it yet is coloured by `until`, where there is one. */
export function bandColor(list, property, nightMode, until = null) {
  const [first, ...rest] = keyOf(list, nightMode).map(({ color }, at) => [list[at].min, color]).reverse();
  return ['step', until ? ['coalesce', ['get', property], ['get', until]] : ['get', property], first[1], ...rest.flat()];
}

const share = (council, measure) => Math.round((council[`${measure}_top_tenth_areas`] / council.areas) * 100);

/** Every council of the four `councils.json` files, by code. `share` is its COUNCIL_BANDS number for each measure, and `other` its name in the register. */
export function councilIndex(files) {
  return new Map(NATIONS.flatMap(({ id }) => files[id].map((council) => [council.code, {
    ...council, name: councilName(council.name), other: council.name, nation: id, share: Object.fromEntries(MEASURES.map((measure) => [measure.id, share(council, measure.id)])),
  }])));
}

/** The council outlines with what colours them. */
export function councilShapes(outlines, councils) {
  return {
    type: 'FeatureCollection',
    features: outlines.features.filter(({ id }) => councils.has(id)).map(({ id, geometry }) => {
      const council = councils.get(id);
      return {
        type: 'Feature', geometry,
        properties: { council: id, name: council.name, ...council.share },
      };
    }),
  };
}

/** One council's numbers (`columns`, `rows`) joined to its outlines, which are in the same order. */
export function councilAreas(council, table, shapes) {
  if (table.rows.length !== shapes.features.length) throw new Error(`The areas of ${council} do not match their outlines.`);
  return table.rows.map((row, at) => {
    const { id, geometry } = shapes.features[at];
    if (row[0] !== id) throw new Error(`The areas of ${council} do not match their outlines.`);
    return { type: 'Feature', geometry, properties: { council, ...Object.fromEntries(table.columns.map((name, i) => [name, row[i]])) } };
  });
}

/** The outlines of a shapes-near-1 file of docs/UK_RISK.md as geometries: { area: geometry }. */
export function exactOutlines({ steps, areas }) {
  const ring = ([x, y, ...ways]) => {
    const line = [[x, y]];
    for (let at = 0; at < ways.length; at += 2) line.push([line.at(-1)[0] + ways[at], line.at(-1)[1] + ways[at + 1]]);
    return [...line, line[0]].map((corner) => corner.map((step) => step / steps));
  };
  return Object.fromEntries(Object.entries(areas).map(([area, polygons]) => {
    const coordinates = polygons.map((rings) => rings.map(ring));
    return [area, coordinates.length === 1 ? { type: 'Polygon', coordinates: coordinates[0] } : { type: 'MultiPolygon', coordinates }];
  }));
}

/** The `areas` of councilAreas in the `outlines` of exactOutlines, where there are any. */
export const withOutlines = (areas, outlines) => (outlines
  ? areas.map((area) => (outlines[area.properties.area] ? { ...area, geometry: outlines[area.properties.area] } : area)) : areas);

const PLACE = /^([ENSW]\d{8})(?:\.([ENSW]\d{8}))?$/;
/** `?place=council` or `?place=council.area`. */
export function parsePlace(text) {
  const [, council = null, area = null] = PLACE.exec(text ?? '') ?? [];
  return { council, area };
}
export const formatPlace = (council, area) => (area ? `${council}.${area}` : council);

export const boxesMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
export const inBox = ([x, y], box) => boxesMeet([x, y, x, y], box);

/** The council under a point, or null at sea and abroad. */
export function councilAt(point, shapes, councils) {
  const hit = shapes.features.find(({ properties, geometry }) => inBox(point, councils.get(properties.council).box)
    && polygonsOf(geometry).some(([outer]) => inRing(point, outer)));
  return hit?.properties.council ?? null;
}

/** How far the outline of a council can be from its real line, in metres, and a little more than that in degrees. */
const [BESIDE_M, BESIDE] = [200, 0.005];
/** The councils that a place can be in: the one around it by the simple outlines, and those whose line is close by. */
export function councilsAt(point, shapes, councils) {
  const around = councilAt(point, shapes, councils);
  const [x, y] = point;
  const box = [x - BESIDE, y - BESIDE, x + BESIDE, y + BESIDE];
  const beside = shapes.features.filter(({ properties: { council }, geometry }) => council !== around && boxesMeet(councils.get(council).box, box)
    && polygonsOf(geometry).some((rings) => rings.some((ring) => metresToLine(point, ring) < BESIDE_M)));
  return [around, ...beside.map(({ properties }) => properties.council)].filter(Boolean);
}

const distance = ([x, y], [west, south, east, north]) => Math.hypot(x - (west + east) / 2, (y - (south + north) / 2) * 1.8);
/** The councils to draw area by area, nearest first. A tilted map can see very far, so there is a limit. */
export function councilsInView(councils, { box, centre }, most) {
  return [...councils.values()].filter((council) => boxesMeet(council.box, box))
    .sort((a, b) => distance(centre, a.box) - distance(centre, b.box)).slice(0, most).map(({ code }) => code);
}

export const areaBox = ({ geometry }) => boxOf(geometry);

/** On a small screen a council can be framed just too far out for its areas, so the camera then goes the rest of the way. */
export const viewOf = ([west, south, east, north]) => ({
  bounds: [[west, south], [east, north]], bearing: 0, zoomOut: 0.2, reach: AREAS_ZOOM + 0.05,
});

/** Fewer than ten with one decimal, and never "0". */
export function countLabel(value) {
  if (value < 0.1) return 'fewer than 0.1';
  return value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString('en-GB');
}
