import { useEffect, useMemo, useState } from 'react';
import { holds } from '../shape';
import { hold } from './mapData';
import { useUkAreas, useUkIndex } from './useUkFiles';
import {
  AREAS_FROM, AREAS_ZOOM, MEASURES, areaBox, boxesMeet, councilAt, councilsInView, formatPlace, inBox, parsePlace, viewOf,
} from './ukRisk';

/** A tilted map can see further than it can show anything. */
const MOST_COUNCILS = 60;
/** So that councils that arrive together are drawn together. */
const GATHER_MS = 250;
/** The colour of a council stays under its areas until they have come in. */
const COVERED_MS = 700;
/** From the whole of Glasgow the next step is often outwards, so what is around it is made ready: no more than this. */
const READY_COUNCILS = 6;
const READY_ZOOM = 12;
const NONE = [];

/** `value` once it has stood still for a moment. */
function useGathered(value, ms = GATHER_MS) {
  const [gathered, setGathered] = useState(value);
  useEffect(() => {
    if (value === gathered) return undefined;
    const timer = setTimeout(() => setGathered(value), ms);
    return () => clearTimeout(timer);
  }, [value, gathered, ms]);
  return gathered;
}

/** The code of the council in the middle of the map, or null at sea and without `data`. */
const useMiddle = (data, centre) => useMemo(() => data && councilAt(centre, data.shapes, data.councils), [data, centre]);

/** `state.uk` of ukLayer.js, the same object until something in it changes. */
const useMapState = ({ shown, measure, councils, areas, bare, council, area }) => useMemo(
  () => (councils ? { shown, measure, councils, areas, bare: bare ? bare.split(',') : NONE, council, area } : null),
  [shown, measure, councils, areas, bare, council, area],
);

/**
 * The fire risk of the UK's councils and their small areas (docs/UK_RISK.md). `region` is what the map shows:
 * { zoom, box, centre, inGlasgow }. In Glasgow the wards' fires show instead, unless `?areas=1` asks for the risk.
 * Before that everything is made ready, once `mapReady`, so that it can come in without a wait.
 * `place` is where a building was picked, [lon, lat], or null: `at` then tells about the area around it.
 * What is described is the picked council or area, or without one in view the council in the middle of the map.
 */
export function useUk({ region, entry, update, mapReady = false, place = null }) {
  const { zoom, box: view, centre, inGlasgow } = region;
  const active = !inGlasgow || entry.areas === '1';
  const near = zoom >= AREAS_ZOOM;
  const ready = !active && mapReady && zoom < READY_ZOOM;
  const measure = entry.risk ?? MEASURES[0].id;
  const index = useUkIndex(active || mapReady || entry.place !== null);
  const { data } = index;

  const picked = parsePlace(entry.place);
  const pickedCouncil = data?.councils.get(picked.council) ?? null;
  const shown = pickedCouncil && boxesMeet(pickedCouncil.box, view) ? pickedCouncil.code : null;
  const middle = useMiddle(active && !shown ? data : null, centre);
  /** At sea, the council last described stays. */
  const [last, setLast] = useState(null);
  const code = shown ?? middle ?? last;
  if (code !== last) setLast(code);

  const inView = useMemo(
    () => (data && (ready || (active && zoom >= AREAS_FROM)) ? councilsInView(data.councils, { box: view, centre }, ready ? READY_COUNCILS : MOST_COUNCILS) : NONE),
    [data, active, ready, zoom, view, centre],
  );
  /** The list of a council's areas can be open from high up, and a link to an area needs its outline. */
  const [listed, setListed] = useState(false);
  const around = useMiddle(place && data, place);
  const extra = [...new Set([listed && active ? code : null, picked.area ? pickedCouncil?.code : null, around])].filter((id) => id && !inView.includes(id));
  const files = useUkAreas(data, [...inView, ...extra]);

  const drawn = useGathered(useMemo(
    () => inView.filter((id) => files.areas.has(id)).sort().join(),
    [inView, files.areas],
  ));
  const areaShapes = useMemo(() => (drawn ? {
    type: 'FeatureCollection', features: drawn.split(',').flatMap((id) => files.areas.get(id) ?? NONE),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a council's areas never change once read
  } : null), [drawn]);
  const bare = useGathered(drawn, COVERED_MS);
  const councilsUrl = data ? hold('councils', data.shapes) : null;
  const areasUrl = areaShapes && hold('areas', areaShapes);

  const council = data?.councils.get(code) ?? null;
  const areas = files.areas.get(code) ?? null;
  const find = (id) => areas?.find(({ properties }) => properties.area === id) ?? null;
  const pickedArea = near && code === picked.council ? find(picked.area) : null;
  const areaId = pickedArea?.properties.area ?? null;

  const at = useMemo(() => {
    const found = place && files.areas.get(around)?.find(({ geometry }) => holds(geometry, place));
    const about = data?.councils.get(around);
    return found ? { area: found.properties, council: about, nation: data.manifest.nations[about.nation], year: data.manifest.forecast_year } : null;
  }, [place, around, data, files.areas]);

  const mapState = useMapState({ shown: active, measure, councils: councilsUrl, areas: areasUrl, bare, council: code, area: areaId });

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
    /** { area, council, nation, year } around the picked building, or null. */
    at,
    areasFailed: files.failed,
    retryAreas: files.retry,
    mapState,
    setListed,
    selectMeasure: (id) => update({ risk: id === MEASURES[0].id ? null : id }),
    showInGlasgow: (on) => update({ areas: on ? '1' : null }),
    /** Picking what is already picked changes nothing. */
    pick: (councilId, area = null) => {
      const chosen = formatPlace(councilId, area);
      if (chosen !== entry.place) update({ place: chosen }, { push: true });
    },
    /** The camera for a place, or null while its outline is not known. */
    viewOf: (chosen) => {
      const { council: id, area } = parsePlace(chosen);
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
