import { useEffect, useMemo, useState } from 'react';
import { hold } from './mapData';
import { useUkAreas, useUkIndex } from './useUkFiles';
import {
  AREAS_ZOOM, MEASURES, areaBox, boxesMeet, councilAt, councilsInView, formatPlace, inBox, parsePlace, viewOf,
} from './ukRisk';

// A tilted map can see further than it can show anything.
const MOST_COUNCILS = 60;
// So that councils that arrive together are drawn together.
const GATHER_MS = 250;
const NONE = [];

/** `value` once it has stood still for a moment. */
function useGathered(value) {
  const [gathered, setGathered] = useState(value);
  useEffect(() => {
    if (value === gathered) return undefined;
    const timer = setTimeout(() => setGathered(value), GATHER_MS);
    return () => clearTimeout(timer);
  }, [value, gathered]);
  return gathered;
}

/** The code of the council in the middle of the map, or null at sea and without `data`. */
const useMiddle = (data, centre) => useMemo(() => data && councilAt(centre, data.shapes, data.councils), [data, centre]);

/** `state.uk` of ukLayer.js, the same object until something in it changes. */
const useMapState = ({ measure, councils, areas, drawn, council, area }) => useMemo(
  () => (councils ? { measure, councils, areas, drawn: drawn ? drawn.split(',') : NONE, council, area } : null),
  [measure, councils, areas, drawn, council, area],
);

/**
 * The fire risk of the UK's councils and their small areas (docs/UK_RISK.md). `region` is what the map shows:
 * { zoom, box, centre, inGlasgow }. In Glasgow the wards' fires show instead, unless `?areas=1` asks for the risk.
 * What is described is the picked council or area, or without one in view the council in the middle of the map.
 */
export function useUk({ region, entry, update }) {
  const { zoom, box: view, centre, inGlasgow } = region;
  const active = !inGlasgow || entry.areas === '1';
  const near = zoom >= AREAS_ZOOM;
  const measure = entry.risk ?? MEASURES[0].id;
  const index = useUkIndex(active || entry.place !== null);
  const { data } = index;

  const picked = parsePlace(entry.place);
  const pickedCouncil = data?.councils.get(picked.council) ?? null;
  const shown = pickedCouncil && boxesMeet(pickedCouncil.box, view) ? pickedCouncil.code : null;
  const middle = useMiddle(active && !shown ? data : null, centre);
  // At sea, the council last described stays.
  const [last, setLast] = useState(null);
  const code = shown ?? middle ?? last;
  if (code !== last) setLast(code);

  const inView = useMemo(
    () => (data && active && near ? councilsInView(data.councils, { box: view, centre }, MOST_COUNCILS) : NONE),
    [data, active, near, view, centre],
  );
  // The list of a council's areas can be open from high up, and a link to an area needs its outline.
  const [listed, setListed] = useState(false);
  const extra = [listed && active ? code : null, picked.area ? pickedCouncil?.code : null].filter((id) => id && !inView.includes(id));
  const files = useUkAreas(data, [...inView, ...extra]);

  const drawn = useGathered(useMemo(
    () => inView.filter((id) => files.areas.has(id)).sort().join(),
    [inView, files.areas],
  ));
  const areaShapes = useMemo(() => (drawn ? {
    type: 'FeatureCollection', features: drawn.split(',').flatMap((id) => files.areas.get(id) ?? NONE),
  // The areas of a council never change once read, so only the list of councils matters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  } : null), [drawn]);
  const councilsUrl = active && data ? hold('councils', data.shapes) : null;
  const areasUrl = areaShapes && hold('areas', areaShapes);

  const council = data?.councils.get(code) ?? null;
  const areas = files.areas.get(code) ?? null;
  const find = (id) => areas?.find(({ properties }) => properties.area === id) ?? null;
  const pickedArea = near && code === picked.council ? find(picked.area) : null;
  const areaId = pickedArea?.properties.area ?? null;

  const mapState = useMapState({ measure, councils: councilsUrl, areas: areasUrl, drawn, council: code, area: areaId });

  return {
    active,
    near,
    status: index.status,
    error: index.error,
    retry: index.retry,
    measure,
    councils: data?.councils ?? null,
    manifest: data?.manifest ?? null,
    nation: council && data ? data.manifest.nations[council.nation] : null,
    council,
    /** The properties of the picked area, or null. */
    area: pickedArea?.properties ?? null,
    areas: areas?.map(({ properties }) => properties) ?? null,
    areasFailed: files.failed,
    retryAreas: files.retry,
    mapState,
    setListed,
    selectMeasure: (id) => update({ risk: id === MEASURES[0].id ? null : id }),
    showInGlasgow: (on) => update({ areas: on ? '1' : null }),
    /** Picking what is already picked changes nothing. */
    pick: (councilId, area = null) => {
      const place = formatPlace(councilId, area);
      if (place !== entry.place) update({ place }, { push: true });
    },
    /** The camera for a place, or null while its outline is not known. */
    viewOf: (place) => {
      const { council: id, area } = parsePlace(place);
      if (area) {
        const shape = files.areas.get(id)?.find(({ properties }) => properties.area === area);
        return shape ? viewOf(areaBox(shape)) : null;
      }
      const box = data?.councils.get(id)?.box;
      return box ? viewOf(box) : null;
    },
  };
}

/** What the map shows before there is one, from the camera it will open with. */
export function firstRegion({ camera, glasgow }) {
  if (!camera?.center) return { zoom: 10, box: glasgow, centre: [(glasgow[0] + glasgow[2]) / 2, (glasgow[1] + glasgow[3]) / 2], inGlasgow: true };
  const [lon, lat] = camera.center;
  const reach = 360 / 2 ** camera.zoom;
  return {
    zoom: camera.zoom, box: [lon - reach, lat - reach / 2, lon + reach, lat + reach / 2], centre: camera.center,
    inGlasgow: camera.zoom >= 9 && inBox(camera.center, glasgow),
  };
}
