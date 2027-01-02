import { useEffect, useMemo, useState } from 'react';
import { holds, insidePoint } from '../shape';
import { hold } from './mapData';
import { LEVELS_FROM, MOST_BOROUGHS, isLondon, levelOf } from './london';
import { areaAhead, chanceOf, councilAhead, yearAhead } from './outlook';
import { useAreasAhead, useOutlook } from './useOutlook';
import { useAreaNames, useBoroughs, useExactOutlines, useUkAreas, useUkIndex } from './useUkFiles';
import {
  AREAS_FROM, AREAS_ZOOM, MEASURES, areaBox, boxesMeet, councilAt, councilsAt, councilsInView, formatPlace, inBox, parsePlace,
  viewOf, withOutlines,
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
/** From this close the small areas are drawn by their exact outlines, for no more than this many councils, the nearest ones. */
const [EXACT_ZOOM, EXACT_COUNCILS] = [12, 12];
/** From this many degrees of latitude in view the map is about the whole country, and no single council is described. */
const WHOLE_SPAN = 4.5;
/** Marks a list of drawn councils whose areas carry the chances of the years ahead. */
const CHANCES = '+';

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

/** The name of a small area's ward in `files` of useAreaNames, or null. */
const wardIn = (files, { council, area }) => files.get(council)?.[area] ?? null;

/** The code of the council in the middle of the map, or null at sea and without `data`. */
const useMiddle = (data, centre) => useMemo(() => data && councilAt(centre, data.shapes, data.councils), [data, centre]);

/** `state.uk` of ukLayer.js, the same object until something in it changes. */
const useMapState = ({ shown, measure, chance, councils, areas, listed, bare, council, area }) => useMemo(
  () => (councils ? { shown, measure, chance, councils, areas, listed, bare: bare ? bare.split(',') : NONE, council, area } : null),
  [shown, measure, chance, councils, areas, listed, bare, council, area],
);

/** Those `codes` whose file has arrived, together, as text. */
const useArrived = (codes, files, mark = '') => useGathered(useMemo(() => mark + codes.filter((id) => files.has(id)).sort().join(), [codes, files, mark]));

/**
 * The fire risk of the UK's councils and their small areas (docs/UK_RISK.md). `region` is what the map shows:
 * { zoom, box, centre, middle, inGlasgow } of cityMap.js. In Glasgow the wards' fires show instead, unless `?areas=1` asks for the risk.
 * Before that everything is made ready, once `mapReady`, so that it can come in without a wait.
 * `place` is the [lon, lat] of the card that is open, or null: `at` then tells about the small area around it, which is outlined, and
 * without one about the picked area. `known` is { council, area } of a place whose small area is known, so that no outline has to
 * tell it. `building` is the `look` of a picked building, or null: `ownLevel` is about it, in London only.
 * What is described is the picked council or area, or without one in view the council in the middle of the map.
 */
export function useUk({ region, entry, update, mapReady = false, place = null, known = null, building = null }) {
  const { zoom, box: view, centre, middle: mapMiddle = centre, inGlasgow } = region;
  const active = !inGlasgow || entry.areas === '1';
  const near = zoom >= AREAS_ZOOM;
  const ready = !active && mapReady && zoom < READY_ZOOM;
  const measure = entry.risk ?? MEASURES[0].id;
  const index = useUkIndex(active || mapReady || entry.place !== null);
  const { data } = index;

  const picked = parsePlace(entry.place);
  const pickedCouncil = data?.councils.get(picked.council) ?? null;
  const shown = pickedCouncil && boxesMeet(pickedCouncil.box, view) ? pickedCouncil.code : null;
  const looking = active && !shown ? data : null;
  const inSight = useMiddle(looking, centre);
  const inMiddle = useMiddle(looking, mapMiddle);
  const middle = inSight ?? inMiddle;
  /** At sea, the council last described stays. */
  const [last, setLast] = useState(null);
  /** The whole country is in view and nothing in it was chosen. */
  const whole = active && picked.council === null && view[3] - view[1] > WHOLE_SPAN;
  const code = whole ? null : shown ?? middle ?? last;
  if (code !== last) setLast(code);

  const inView = useMemo(
    () => (data && (ready || (active && zoom >= AREAS_FROM)) ? councilsInView(data.councils, { box: view, centre }, ready ? READY_COUNCILS : MOST_COUNCILS) : NONE),
    [data, active, ready, zoom, view, centre],
  );
  /** The list of a council's areas can be open from high up, and a link to an area needs its outline. */
  const [listed, setListed] = useState(false);
  const knownCouncil = known?.council ?? null;
  /** The councils that the place of the open card can be in. */
  const possible = useMemo(() => {
    if (!place || !data) return NONE;
    return knownCouncil ? [knownCouncil] : councilsAt(place, data.shapes, data.councils);
  }, [place, data, knownCouncil]);
  const pickedFrom = picked.area ? pickedCouncil?.code : null;
  const extra = [...new Set([listed && active ? code : null, pickedFrom, ...possible])].filter((id) => id && !inView.includes(id));
  const wanted = [...inView, ...extra];
  const councilFiles = useUkAreas(data, wanted);
  const close = active && zoom >= EXACT_ZOOM ? inView.slice(0, EXACT_COUNCILS) : NONE;
  const exact = useExactOutlines(data, [...new Set([...close, ...[pickedFrom, ...possible].filter(Boolean)])]);
  const asked = active && entry.ahead ? Number(entry.ahead) : null;
  const outlook = useOutlook(active ? data : null, asked, wanted);
  /** How many years after the forecast in use the page looks, or null for the forecast itself. */
  const ahead = outlook.manifest ? asked : null;
  const files = useAreasAhead(councilFiles.files, outlook.areas, ahead !== null);

  const arrived = useArrived(inView, files, ahead ? CHANCES : '');
  const drawn = arrived.replace(CHANCES, '');
  const exactArrived = useArrived(inView, exact.files);
  /** The colours change once what is drawn carries them. */
  const chance = ahead && outlook.councilsUrl && arrived.startsWith(CHANCES) ? chanceOf(measure, ahead) : null;
  const areaShapes = useMemo(() => (drawn ? {
    type: 'FeatureCollection', features: drawn.split(',').flatMap((id) => withOutlines(files.get(id) ?? NONE, exact.files.get(id))),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a council's areas never change once read
  } : null), [arrived, exactArrived]);
  const bare = useGathered(drawn, COVERED_MS);

  const leveled = active && measure === 'buildings' && !ahead && zoom >= LEVELS_FROM;
  const inLondon = useMemo(() => (leveled ? inView.filter(isLondon).slice(0, MOST_BOROUGHS) : NONE), [leveled, inView]);
  const london = useBoroughs([...new Set([...inLondon, ...possible.filter(isLondon)])]);
  const boroughs = useArrived(inLondon, london.files);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a borough's levels never change once read
  const londonListed = useMemo(() => (boroughs ? boroughs.split(',').map((id) => london.files.get(id)).filter(Boolean) : null), [boroughs]);
  const councilsUrl = outlook.councilsUrl ?? (data ? hold('councils', data.shapes) : null);
  const areasUrl = areaShapes && hold('areas', areaShapes);

  const council = data?.councils.get(code) ?? null;
  const areas = files.get(code) ?? null;
  const pickedCode = active && near && code === picked.council ? picked.area : null;
  const pickedArea = useMemo(() => (pickedCode && areas?.find(({ properties }) => properties.area === pickedCode)) || null, [areas, pickedCode]);

  /** Whether the areas around the place have come, by their exact outlines or without hope of those. */
  const searchable = possible.length > 0 && possible.every((id) => councilFiles.files.has(id) && (known || exact.files.has(id) || exact.lost.has(id)));
  const aroundArea = useMemo(() => {
    if (!searchable) return null;
    const isAround = known ? ({ properties }) => properties.area === known.area : ({ geometry }) => holds(geometry, place);
    for (const id of possible) {
      const found = withOutlines(councilFiles.files.get(id), exact.files.get(id)).find(isAround);
      if (found) return found;
    }
    return null;
  }, [searchable, place, known, possible, councilFiles.files, exact.files]);
  const around = aroundArea?.properties.council ?? possible[0] ?? null;
  const atArea = place ? aroundArea : pickedArea;
  /** Those of the council in view come before an area is pressed, or its card would change its title. */
  const names = useAreaNames(data, [...new Set([atArea?.properties.council, ...possible, active && (near || listed) ? code : null])].filter(Boolean));
  const at = useMemo(() => {
    if (!atArea) return null;
    const about = data.councils.get(atArea.properties.council);
    return {
      area: atArea.properties, ward: wardIn(names.files, atArea.properties), council: about,
      nation: data.manifest.nations[about.nation], year: data.manifest.forecast_year, middle: place ?? insidePoint(atArea.geometry),
    };
  }, [atArea, place, data, names.files]);
  const atStatus = () => {
    if (at) return 'ready';
    if (!place || (data && !around)) return 'none';
    if (index.status === 'error' || councilFiles.failed) return 'error';
    return searchable ? 'none' : 'loading';
  };
  const areaId = at && near ? at.area.area : null;
  /** { level, manifest } of a picked building in London, or null. */
  const ownLevel = useMemo(() => {
    const borough = isLondon(around) && london.files.get(around);
    return building && borough && london.manifest ? { level: levelOf(building, [borough]), manifest: london.manifest } : null;
  }, [building, around, london.files, london.manifest]);

  const mapState = useMapState({
    shown: active, measure, chance, councils: councilsUrl, areas: areasUrl, listed: londonListed, bare, council: code, area: areaId,
  });

  return {
    active,
    near,
    status: index.status,
    error: index.error,
    retry: index.retry,
    measure,
    /** London's listed buildings show on the map. */
    leveled: londonListed !== null,
    councils: data?.councils ?? null,
    manifest: data?.manifest ?? null,
    nation: council && data ? data.manifest.nations[council.nation] : null,
    council,
    /** The map is about the whole country, and `council` is null. */
    whole: whole && data !== null && data !== undefined,
    /** Null for the forecast in use, else { years, year, council, of }: figures of outlook.js, null until they have come. */
    ahead: ahead && {
      years: ahead,
      year: yearAhead(data.manifest.forecast_year, ahead),
      council: code && councilAhead(outlook.councils, code, measure, ahead),
      of: (id) => areaAhead(outlook.areas.get(code), id, measure, ahead),
    },
    /** What the page says about the years ahead, or null where none are offered. */
    outlook: outlook.manifest,
    selectAhead: (years) => update({ ahead: years ? String(years) : null }),
    /** The properties of the picked area, or null. */
    area: pickedArea?.properties ?? null,
    areas: areas?.map(({ properties }) => properties) ?? null,
    /** { area, ward, council, nation, year, middle } around `place`, or of the picked area, or null. `ward` names the area, where a code would. */
    at,
    /** 'ready', 'loading' or 'error', and 'none' where there is no such area. */
    atStatus: atStatus(),
    wardOf: (properties) => wardIn(names.files, properties),
    ownLevel,
    areasFailed: councilFiles.failed || london.failed || outlook.failed,
    retryAreas: () => {
      if (index.status === 'error') index.retry();
      councilFiles.retry();
      exact.retry();
      london.retry();
      outlook.retry();
    },
    mapState,
    setListed,
    selectMeasure: (id) => update({ risk: id === MEASURES[0].id ? null : id }),
    showInGlasgow: (on, years = null) => update({ areas: on ? '1' : null, ahead: years ? String(years) : null }),
    /** Picking what is already picked changes nothing. */
    pick: (councilId, area = null) => {
      const chosen = formatPlace(councilId, area);
      if (chosen !== entry.place) update({ place: chosen }, { push: true });
    },
    /** Lets go of a picked area, and stays with its council. */
    leaveArea: () => {
      if (picked.area) update({ place: picked.council });
    },
    /** The name of the council around a [lon, lat], or null. */
    nameAt: (place) => (data ? data.councils.get(councilAt(place, data.shapes, data.councils))?.name ?? null : null),
    /** The camera for a place, or null while its outline is not known. */
    viewOf: (chosen) => {
      const { council: id, area } = parsePlace(chosen);
      if (area) {
        const shape = councilFiles.files.get(id)?.find(({ properties }) => properties.area === area);
        return shape ? viewOf(areaBox(shape)) : null;
      }
      const box = data?.councils.get(id)?.box;
      return box ? viewOf(box) : null;
    },
  };
}

/** What the map shows before there is one, from the camera it will open with: a view, or `bounds` to fit. */
export function firstRegion({ camera, glasgow }) {
  if (!camera?.center) {
    const box = camera?.bounds.flat() ?? glasgow;
    const inGlasgow = box.every((side, at) => side === glasgow[at]);
    return { zoom: inGlasgow ? 10 : 5, box, centre: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], inGlasgow };
  }
  const [lon, lat] = camera.center;
  const reach = 360 / 2 ** camera.zoom;
  return {
    zoom: camera.zoom, box: [lon - reach, lat - reach / 2, lon + reach, lat + reach / 2], centre: camera.center,
    inGlasgow: camera.zoom >= 9 && inBox(camera.center, glasgow),
  };
}
