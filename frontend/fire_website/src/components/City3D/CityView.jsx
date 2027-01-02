import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../../App.css';
import '../glass/styles';
import { MAP_BASEMAP_ENABLED } from '../../config';
import { storedNightMode } from '../../storedNightMode';
import { useApiResource } from '../../useApiResource';
import Announcer from './Announcer';
import { buildingTitle } from './building/facts';
import { minutesText, streetsNamed } from './arrivals/arrivals';
import { useArrivals } from './arrivals/useArrivals';
import { useCityArrivals } from './arrivals/useCityArrivals';
import { useStreetNames } from './arrivals/useStreetNames';
import { outlineOf } from './cities';
import CityLayout from './CityLayout';
import { SourcesContext, useSources } from './credits/useSources';
import { useEngines } from './engines/useEngines';
import { boxOf, holds } from './shape';
import { useEssentials } from './essentials/useEssentials';
import FindPlace from './find/FindPlace';
import { useFires } from './fires/useFires';
import { mapRoom, pickRoom } from '../glass/mapRoom';
import { useFlood } from './flood/useFlood';
import { useZones } from './flood/zones';
import { useHour } from './hour/useHour';
import { useMoving } from './moving/useMoving';
import { yearLabel } from './fires/firesLayer';
import { PLACES, PLACES_ELSEWHERE, WHOLE_CITY, WHOLE_UK, landingOf, openingCamera, wardView } from './places';
import { useSites } from './sites/useSites';
import { formatPlace, parsePlace } from './uk/ukRisk';
import { firstRegion, useUk } from './uk/useUk';
import { burntTitle } from './burnt/burnt';
import { useBurnt } from './burnt/useBurnt';
import { useWater } from './water/useWater';
import { waterName } from './water/water';
import { useAnnouncer } from './useAnnouncer';
import { useOnce } from './useOnce';
import { formatCamera, parseCamera, useCityLocation } from './useCityLocation';
import { BAR, COMPACT, PAGE_SCROLLS, useMedia } from '../glass/useMedia';
import { hasWebGL2 } from './webgl';
import { smoothness } from '../../smoothness/smoothness';

const NOTICES = {
  openmaptiles: 'Streets and names could not load. Everything else works.',
  terrain: 'Terrain could not load, so some ground is drawn flat. Everything else works.',
  contours: 'The height lines could not load. Everything else works.',
  buildings: 'Some buildings could not load. The counts and lists are not affected.',
  'flood-zones-england': 'Some flood zones of England could not load, so the map may show fewer than there are.',
  'flood-zones-scotland': 'Some flood zones of Scotland could not load, so the map may show fewer than there are.',
  'flood-zones-wales': 'Some flood zones of Wales could not load, so the map may show fewer than there are.',
  'open-water': 'Some open water could not load. The list of the nearest water is not affected.',
};
const DATA_FAILED = 'The city data could not load.';
const SITE_ZOOM = 15.5;
/** The signs are asked for a little before they show (sitesLayer.js). */
const SIGNS_ZOOM = 7;
const STREET_ZOOM = 15;
/** Between a picked building and the card about it. */
const PICK_ROOM_PX = { above: 60, beside: 130 };
/** Between a frame and the cards at its right. */
const CARD_ROOM_PX = 30;
/** Lower than usual, so that the blocks do not hide the streets that the engines take. */
const FIRE_PITCH = 25;
/** Beside the card at the left: the lean spreads the near end of the ways, and a sign is half as wide again. */
const FIRE_ROOM_PX = 90;
const WATER_ZOOM = 14.5;
/** How far above the middle of a small screen a chosen place comes to rest, clear of its card. */
const ABOVE_CARD = 0.3;
const WATER_CARDS = ['water', 'hydrant'];
/** What can be picked and has a card. A small area is picked in the address (useUk.js), and its card goes with that. */
const CARDS = ['block', 'site', 'street', 'postcode', 'essential', 'burnt', ...WATER_CARDS];
/** Those whose card answers the three questions about a place. */
const PLACE_CARDS = ['block', 'street', 'postcode'];
/** How much of an upright phone such a card takes at most, as bar.css has it. */
const PLACE_CARD_SHARE = 0.46;
const EXTERNAL = { external: true };
const GLASGOW = WHOLE_CITY.bounds.flat();
/** Where the page is about without a map. */
const HOME = firstRegion({ camera: null, glasgow: GLASGOW });
const NO_MAP = ['unsupported', 'failed'];
/** Every city of the list, Glasgow among them, for the search. */
const CITIES_TO_FIND = PLACES_ELSEWHERE.slice(1);

/** The camera of a link, for the map to show as it is. Without an offset the map would move a place clear of the cards, and so drift at every Back. */
function linkCamera(at) {
  const camera = parseCamera(at);
  return camera && { ...camera, offset: [0, 0] };
}

/** What a pick on the map says aloud. The card and the ward select show the rest. */
function describePick(hit, state) {
  if (!hit) return 'Nothing selected.';
  if (hit.kind === 'block') return `Selected: ${buildingTitle(hit.look)}.`;
  if (hit.kind === 'street') return 'Selected a street.';
  if (['site', 'essential'].includes(hit.kind)) return `Selected ${hit.properties.name}.`;
  if (hit.kind === 'burnt') return `Selected ${burntTitle(hit.properties)}.`;
  if (hit.kind === 'water') return `Selected ${waterName(hit.properties)}.`;
  if (hit.kind === 'hydrant') return 'Selected a hydrant.';
  if (hit.kind === 'area') return `Selected the small area ${hit.properties.name}. Its card is open.`;
  if (hit.kind === 'council') return `Selected ${hit.properties.name}.`;
  const ward = state?.wards.features.find(({ properties }) => properties.ward_id === hit.wardId);
  return ward ? `Selected ward ${ward.properties.ward_name}.` : '';
}

export default function CityView() {
  const [nightMode, setNightMode] = useState(storedNightMode);
  const [supported] = useState(hasWebGL2);
  const [mapStatus, setMapStatus] = useState(supported ? 'loading' : 'unsupported');
  const [failure, setFailure] = useState('failed');
  const [mapErrors, setMapErrors] = useState(() => new Set());
  const [pick, setPick] = useState(null);
  const [message, announce] = useAnnouncer();
  const compact = useMedia(COMPACT);
  const bar = useMedia(BAR);
  const pageScrolls = useMedia(PAGE_SCROLLS);
  const container = useRef(null);
  const controls = useRef(null);
  const panels = useRef(null);
  const city = useRef(null);
  // False until there is a map to act on. Its buttons wait for it, so that nothing is announced that did not happen.
  const [hasMap, setHasMap] = useState(false);

  // Set below, once the wards are known.
  const onRestore = useRef(null);
  const { entry, update } = useCityLocation((restored, left) => onRestore.current?.(restored, left));
  const [opening] = useState(() => ({ 
    camera: parseCamera(entry.at) ?? openingCamera(entry), wardId: entry.at || entry.place ? null : entry.ward, place: entry.at ? null : entry.place,
  }));
  const [region, setRegion] = useState(() => firstRegion({ camera: opening.camera, glasgow: GLASGOW }));
  const shownRegion = NO_MAP.includes(mapStatus) ? HOME : region;
  // What was asked for before the map was made, { camera, text }: shown and said once there is one.
  const waiting = useRef(null);
  // Set once the reader has moved the map elsewhere, when saying that it shows the link's ward would be wrong.
  const movedOn = useRef(false);
  const wardsFile = useApiResource('/data/city3d/wards.geojson', DATA_FAILED, EXTERNAL);
  const wards = wardsFile.data?.years && wardsFile.data.features ? wardsFile.data : null;
  const dataFailed = wardsFile.status === 'error' || (wardsFile.status === 'ready' && !wards);

  const pickedPlace = PLACE_CARDS.includes(pick?.kind) ? pick.look?.at ?? pick.properties.at : null;
  const uk = useUk({ region: shownRegion, entry, update, mapReady: mapStatus === 'ready', place: pickedPlace, known: pick?.properties.known ?? null, building: pick?.look ?? null });
  const card = pick ?? (uk.area && uk.at ? { kind: 'area', properties: { area: uk.area.area, at: uk.at.middle } } : null);
  const { inGlasgow } = shownRegion;
  /** What only Glasgow has is not asked for before the map has been there. */
  const glasgowSeen = useOnce(inGlasgow);
  const baseFires = useFires({ wards, entry, update, hidden: uk.active });
  const findWard = (data, id) => data?.features.find(({ properties }) => properties.ward_id === id);

  function show(camera, text) {
    movedOn.current = true;
    if (!city.current) {
      waiting.current = { camera, text };
      return;
    }
    city.current.fly(camera);
    announce(text);
  }

  // Choosing a ward in the menu or the table, or going Back to one, shows it. A pick on the map does not move it.
  function showWard(id) {
    const ward = findWard(wards, id);
    if (ward) show(wardView(ward), `Showing ${ward.properties.ward_name} on the map.`);
  }

  // Play, Pause and Next year change the year without moving focus, so say what happened once.
  const fires = {
    ...baseFires,
    togglePlay: () => {
      const { years, index, counts, playing, reducedMotion } = baseFires;
      baseFires.togglePlay();
      if (!years.length) return;
      const at = (position) => `${yearLabel(years[position])}, ${counts[position]} dwelling fires, ${years[position].forecast ? 'forecast' : 'observed'}`;
      if (playing) announce(`Paused at ${at(index)}.`);
      else if (reducedMotion) announce(`${at((index + 1) % years.length)}.`);
      else announce('Playing the years.');
    },
  };
  const wardText = useApiResource(wards && glasgowSeen ? `/data/city3d/wards/${fires.wardId}.json` : null, DATA_FAILED, EXTERNAL);
  const flood = useFlood({ entry, update, wardText, wanted: glasgowSeen });
  const hours = useHour({ entry, update, hidden: !inGlasgow && !entry.traffic && !entry.people && !entry.fire && !entry.reach });
  const moving = useMoving({ entry, update, hours, region: shownRegion });
  const moment = useMemo(() => ({ hour: hours.hour, day: hours.day }), [hours.hour, hours.day]);
  const [streetsWanted, setStreetsWanted] = useState(false);
  const cardPlace = card?.kind === 'area' ? card.properties.at : pickedPlace;
  const cityArrivals = useCityArrivals({ entry, update, moment, region: shownRegion, place: cardPlace, hidden: inGlasgow });
  const glasgowArrivals = useArrivals({ entry, update, moment, wanted: inGlasgow && (streetsWanted || Boolean(cardPlace)), hidden: !inGlasgow });
  const arrivals = inGlasgow ? glasgowArrivals : cityArrivals;
  const cityStreets = useStreetNames({ wanted: streetsWanted && !inGlasgow, region: shownRegion });
  const streets = inGlasgow
    ? { status: glasgowArrivals.status, retry: glasgowArrivals.retry, where: 'Glasgow', find: (typed) => (glasgowArrivals.data ? streetsNamed(glasgowArrivals.data, typed) : []) }
    : cityStreets;
  const engines = useEngines({ entry, update, moment, wanted: Boolean(cardPlace) });
  const [follow, setFollow] = useState(false);
  const sites = useSites({ entry, update, wanted: useOnce(mapStatus === 'ready' && (inGlasgow || region.zoom >= SIGNS_ZOOM)) });
  const water = useWater({ entry, update, centre: shownRegion.centre, picked: pick?.kind === 'water' ? pick.properties.id : null });
  const essentials = useEssentials({ entry, update, centre: shownRegion.centre });
  const zones = useZones({ entry, update, region: shownRegion, nation: uk.council?.nation });
  const burnt = useBurnt({ entry, update, picked: pick?.kind === 'burnt' ? pick.properties.id : null });
  const [menuSeen, setMenuSeen] = useState(false);
  const sources = useSources(inGlasgow || menuSeen || dataFailed);
  const pin = ['street', 'postcode'].includes(pick?.kind) ? pick.properties.at : null;

  if (pick?.kind === 'site' && !sites.on) setPick(null);
  if (pick?.kind === 'essential' && !essentials.on) setPick(null);
  if (pick?.kind === 'burnt' && !burnt.on) setPick(null);
  if (WATER_CARDS.includes(pick?.kind) && !water.on) setPick(null);

  /** What a layer could not load is no longer missing once the layer is off, and is asked for again when it comes back. */
  const shownSources = { 'open-water': water.on, 'flood-zones-england': zones.drawn, 'flood-zones-wales': zones.drawn, 'flood-zones-scotland': zones.drawn };
  const isGone = (id) => shownSources[id] === false;
  if ([...mapErrors].some(isGone)) setMapErrors(new Set([...mapErrors].filter((id) => !isGone(id))));

  const { year, wardId, pickWard } = fires;
  const floodState = inGlasgow ? flood.mapState : null;
  const reachState = arrivals.mapState;
  const mapState = useMemo(
    () => (wards && year
      ? { nightMode, wards, year, wardId, flood: floodState, zones: zones.drawn, burnt: burnt.mapState, moving: moving.mapState, reach: reachState, engines: engines.mapState, sites: sites.mapState, essentials: essentials.mapState, water: water.mapState, uk: uk.mapState, elsewhere: !inGlasgow, contours: glasgowSeen, place: pin } : null),
    [nightMode, wards, year, wardId, floodState, zones.drawn, burnt.mapState, moving.mapState, reachState, engines.mapState, sites.mapState, essentials.mapState, water.mapState, uk.mapState, inGlasgow, glasgowSeen, pin],
  );
  const latestState = useRef(mapState);
  const latestPickWard = useRef(pickWard);
  const latestPickPlace = useRef(uk.pick);
  const latestLeaveArea = useRef(uk.leaveArea);
  /** Where a small area was pressed, to be moved clear of the card that it opens. */
  const pressedArea = useRef(null);
  const latestAnnounce = useRef(announce);
  const latestStartFire = useRef(null);
  const hasData = mapState !== null;

  const areaCode = uk.area?.area ?? null;
  // A pick's card is at the top of the side column, which may have been scrolled away from it.
  useEffect(() => {
    if (pick || areaCode) panels.current.scrollTop = 0;
    const place = pick?.look?.at ?? (pick?.flown ? null : pick?.properties.at) ?? (areaCode && pressedArea.current);
    pressedArea.current = null;
    if (!place) return;
    const box = (element) => element.getBoundingClientRect();
    const map = box(container.current);
    city.current?.reveal(place, compact
      ? pickRoom(map, box(controls.current.querySelector('.city-drop')), bar && (areaCode || PLACE_CARDS.includes(pick.kind)) ? PLACE_CARD_SHARE : 0)
      : { right: box(panels.current).left - map.left - PICK_ROOM_PX.beside });
  }, [pick, areaCode, compact, bar]);

  useEffect(() => {
    latestState.current = mapState;
    latestPickWard.current = pickWard;
    latestPickPlace.current = uk.pick;
    latestLeaveArea.current = uk.leaveArea;
    latestAnnounce.current = announce;
    latestStartFire.current = startFire;
    onRestore.current = (restored, left) => {
      setPick(null);
      city.current?.setPicked(null);
      const home = openingCamera(restored);
      if (restored.place !== left.place) show(linkCamera(restored.at) ?? (restored.place && viewOfPlace(restored.place)) ?? home, 'Showing that view again.');
      else if (restored.ward && (restored.ward !== left.ward || !restored.at)) showWard(restored.ward);
      else if (restored.at) show(linkCamera(restored.at), 'Showing that view again.');
      else show(home, home === WHOLE_UK ? 'Showing the whole UK.' : 'Showing all of Glasgow.');
    };
  });
  useEffect(() => {
    if (mapState) city.current?.update(mapState);
  }, [mapState]);
  /** The pieces of the opening view get their words and rows as their files arrive, and are higher then. */
  useEffect(() => {
    if (!hasMap) return undefined;
    city.current?.fitOpening();
    if (!window.ResizeObserver) return undefined;
    const pieces = new ResizeObserver(() => city.current?.fitOpening());
    pieces.observe(controls.current);
    return () => pieces.disconnect();
  }, [hasMap, hasData, uk.whole]);

  const onCamera = useCallback((at) => update({ at }), [update]);

  useEffect(() => {
    if (!supported) smoothness.mapFailed('unsupported');
    if (!supported || !hasData) return undefined;
    const controller = new AbortController();
    let created;
    const remove = () => {
      if (!created) return;
      if (city.current === created) {
        city.current = null;
        setHasMap(false);
      }
      created.remove();
      created = null;
    };
    const fail = (reason) => {
      setFailure(reason);
      setMapStatus('failed');
      smoothness.mapFailed(reason);
    };
    const initial = latestState.current;
    const linked = findWard(initial.wards, opening.wardId);
    import('./cityMap').then(({ createCityMap }) => createCityMap({
      container: container.current,
      state: initial,
      camera: linked ? wardView(linked) : opening.camera,
      signal: controller.signal,
      room: () => {
        const main = controls.current.closest('.city-main');
        return mapRoom(...[container.current, ...['.city-drop', '.city-years, .uk-strip, .reach-strip'].map((name) => controls.current.querySelector(name)),
          main.querySelector('.city-questions') ?? main.closest('.city-tabbed')?.querySelector('.city-brand')].map((element) => element?.getBoundingClientRect()));
      },
      onCamera,
      onRegion: setRegion,
      onReady: () => {
        setMapStatus('ready');
        smoothness.mapReady();
        // Once, for a link that opens on its ward.
        if (linked && !movedOn.current) latestAnnounce.current(`Showing ${linked.properties.ward_name} on the map.`);
      },
      onSourceError: (id) => {
        setMapErrors((known) => (known.has(id) ? known : new Set(known).add(id)));
        smoothness.layerFailed(id);
      },
      onFire: (at) => latestStartFire.current(at),
      onFollowEnd: () => setFollow(false),
      onContextLost: () => {
        remove();
        fail('lost');
      },
      onPick: (hit) => {
        setPick(hit && CARDS.includes(hit.kind) ? hit : null);
        pressedArea.current = hit?.kind === 'area' ? hit.properties.at : null;
        if (hit?.properties.council) latestPickPlace.current(hit.properties.council, hit.properties.area);
        else latestLeaveArea.current();
        if (hit?.wardId) latestPickWard.current(hit.wardId);
        latestAnnounce.current(describePick(hit, latestState.current));
      },
    })).then((result) => {
      created = result;
      if (controller.signal.aborted) {
        remove();
        return;
      }
      city.current = created;
      setHasMap(true);
      if (waiting.current) {
        created.fly(waiting.current.camera);
        latestAnnounce.current(waiting.current.text);
        waiting.current = null;
      }
      // Browser checks set window.cityCheck to inspect the built map.
      if (import.meta.env.DEV || window.cityCheck) window.cityMap = created.map;
      if (latestState.current !== initial) created.update(latestState.current);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      console.warn(error);
      fail('failed');
    });
    return () => {
      controller.abort();
      remove();
    };
  }, [supported, hasData, opening, onCamera]);

  function changeNightMode(enabled) {
    setNightMode(enabled);
    try {
      window.localStorage.setItem('fireSightNightMode', String(enabled));
    } catch {
      // Storage can be unavailable in restricted browser contexts.
    }
  }

  function closePick() {
    setPick(null);
    uk.leaveArea();
    city.current?.setPicked(null);
    // The card has gone, and with it the focus: the map is where the pick was made.
    container.current?.querySelector('canvas')?.focus();
  }

  function showBlock({ uid, lon, lat, height }) {
    setPick(null);
    movedOn.current = true;
    city.current?.setPicked(uid);
    city.current?.fly({ center: [lon, lat], zoom: 17 });
    container.current.scrollIntoView?.({ block: 'nearest' });
    announce(`Showing the block ${uid}${height ? `, ${height} m average height` : ''}, on the map.`);
  }

  /** From the right edge of the map to past the cards, on a screen that has them there. Without a card their column has a width only in its style. */
  function besidePanels() {
    const { width, right } = getComputedStyle(panels.current.closest('.city-panels'));
    return (parseFloat(width) || 0) + (parseFloat(right) || 0) + CARD_ROOM_PX;
  }
  const aboveCard = () => (compact ? [0, -container.current.clientHeight * ABOVE_CARD] : [0, 0]);

  /** Shows a sign of a list on the map, with its card. `kind` is the kind of pick and `data` what the signs are drawn from. */
  function showSign(kind, data, { name, at, kind: only }) {
    const found = data.features.find(({ properties, geometry }) => properties.name === name && (!only || properties.kind === only) && geometry.coordinates.join() === at.join());
    movedOn.current = true;
    city.current?.setPicked(null);
    setPick({ kind, properties: { ...found.properties, at }, wardId: null, flown: true });
    city.current?.fly({ center: at, zoom: SITE_ZOOM, offset: aboveCard() });
    announce(`Showing ${name} on the map.`);
  }

  function letGo() {
    setPick(null);
    city.current?.setPicked(null);
  }

  function startFire(at) {
    movedOn.current = true;
    letGo();
    uk.leaveArea();
    followEngine(false);
    engines.start(at);
    announce('Fire started. Finding the way for the engines.');
  }

  function followEngine(on) {
    setFollow(on);
    const map = container.current.getBoundingClientRect();
    const cover = compact ? [0, map.top - controls.current.querySelector('.city-drop').getBoundingClientRect().top + map.height] : [map.right - panels.current.getBoundingClientRect().left, 0];
    city.current?.follow(on ? cover.map((pixels) => -pixels / 2) : null);
  }

  /** Once for each fire: the ways of both engines are framed, and what will happen is said. */
  const framed = useRef(entry.at && entry.fire);
  useEffect(() => {
    const { result } = engines;
    if (!result || !hasMap) return;
    if (framed.current !== entry.fire) {
      const [west, south, east, north] = boxOf({ type: 'MultiPolygon', coordinates: [result.engines.map(({ drive }) => drive.line)] });
      const map = container.current.getBoundingClientRect();
      const drop = controls.current.querySelector('.city-drop').getBoundingClientRect();
      const clear = compact ? {} : { left: drop.right - map.left + FIRE_ROOM_PX, right: besidePanels() };
      city.current?.fly({ bounds: [[west, south], [east, north]], bearing: 0, pitch: FIRE_PITCH, zoomOut: compact ? 0.35 : 0.15, clear });
      const [first, second] = result.engines;
      announce(`The first engine comes from ${first.station} after ${minutesText(first.arrives)}${second ? `, the second from ${second.station} after ${minutesText(second.arrives)}` : ''}.`);
    }
    framed.current = entry.fire;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new hour changes the times, not what is framed
  }, [engines.result, hasMap]);

  const wardNames = useMemo(() => wards?.features.map(({ properties }) => ({ id: properties.ward_id, name: properties.ward_name })) ?? null, [wards]);
  const wardNameAt = (place) => wards?.features.find(({ geometry }) => holds(geometry, place))?.properties.ward_name;

  /** A street or a postcode of the search: a step of its own, as flyTo makes for a city. */
  function showFound(kind, { name, at, council, area }) {
    movedOn.current = true;
    const camera = { center: at, zoom: STREET_ZOOM };
    update({ at: formatCamera(landingOf({ ...camera, bearing: 0 })), place: null }, { push: true });
    city.current?.setPicked(null);
    setPick({ kind, properties: { name, at, known: area ? { council, area } : null }, wardId: null, flown: true });
    city.current?.fly({ ...camera, offset: aboveCard() });
    announce(`Showing ${name} on the map. Its card is open.`);
  }

  function showBurnt({ view, ...properties }) {
    movedOn.current = true;
    city.current?.setPicked(null);
    setPick({ kind: 'burnt', properties, wardId: null, flown: true });
    city.current?.fly({ ...view, offset: aboveCard() });
    announce(`Showing ${burntTitle(properties)} on the map.`);
  }

  function showWater({ kind, properties, name, at }) {
    movedOn.current = true;
    city.current?.setPicked(null);
    setPick({ kind, properties: { ...properties, at }, wardId: null, flown: true });
    city.current?.fly({ center: at, zoom: kind === 'water' ? WATER_ZOOM : SITE_ZOOM, offset: aboveCard() });
    announce(`Showing ${name} on the map.`);
  }

  /** The camera for a council, or for a small area clear of the card that opens with it. On a phone every frame is clear of the card. */
  function viewOfPlace(place) {
    const view = uk.viewOf(place);
    if (!view || compact || !parsePlace(place).area) return view;
    return { ...view, clear: { right: besidePanels() } };
  }

  /** For a link that names a place and no camera, once the place is known. */
  const linkedView = opening.place && hasMap ? uk.viewOf(opening.place) : null;
  const linkShown = useRef(false);
  useEffect(() => {
    if (!linkedView || linkShown.current) return;
    linkShown.current = true;
    if (!movedOn.current) city.current?.fly(viewOfPlace(opening.place));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as soon as the place is known
  }, [linkedView]);

  function chooseCouncil(code) {
    uk.pick(code);
    show(uk.viewOf(code), `Showing ${uk.councils.get(code).name} on the map.`);
  }

  function chooseArea({ area, name }) {
    letGo();
    uk.pick(uk.council.code, area);
    show(viewOfPlace(formatPlace(uk.council.code, area)), `Showing ${name} on the map.`);
  }

  function chooseWard(id) {
    fires.selectWard(id);
    showWard(id);
  }

  /** A place of the search: a city, town or ward with a camera of its own, a council or a ward of Glasgow. */
  function showPlace({ kind, place, code, id }) {
    letGo();
    if (place) flyTo(place);
    else if (kind === 'council') chooseCouncil(code);
    else chooseWard(id);
  }

  /** What the search found is on the map, so the keyboard goes there too. On a phone that puts its keyboard away. */
  const onMap = (showFound) => (found) => {
    showFound(found);
    container.current?.querySelector('canvas')?.focus();
  };

  /** A step of its own, so that Back returns to the view before. The camera is written again once the map has landed. */
  function flyTo({ name, camera }) {
    movedOn.current = true;
    update({ at: formatCamera(landingOf(camera)), place: null }, { push: true });
    city.current?.fly(camera);
    announce({ Glasgow: 'Showing all of Glasgow.', UK: 'Showing the whole UK.' }[name] ?? `Moved the map to ${name}.`);
  }

  async function retryStreets() {
    const map = city.current;
    if (!map) return;
    setMapErrors((known) => new Set([...known].filter((id) => id !== 'openmaptiles')));
    // The notice and its button go, and with them the focus: the map is what was asked about.
    container.current.querySelector('canvas')?.focus();
    announce('Loading the streets and names again.');
    if (await map.retryStreets()) announce('Streets and names loaded.');
  }

  function skipMap(event) {
    event.preventDefault();
    controls.current?.focus();
    controls.current?.scrollIntoView?.({ block: 'start' });
  }

  const usable = mapStatus === 'loading' || mapStatus === 'ready';
  const onShow = usable && hasMap ? showBlock : null;
  const notices = Object.entries(NOTICES).filter(([id]) => mapErrors.has(id));
  const lost = [
    [sites.on, sites, 'The signs for fire stations could not load.', 'signs'],
    [essentials.on, essentials, 'The care homes, schools and other places could not load.', 'places'],
    [water.on, { status: water.accessStatus, retry: water.retryAccess }, 'The open water could not load.', 'open water'],
    [water.on, { status: water.hydrantStatus, retry: water.retryHydrants }, 'The hydrants could not load.', 'hydrants'],
  ].filter(([on, { status }]) => on && status === 'error').map(([, { retry }, text, name]) => ({ name, text, retry }));
  return (
    <SourcesContext.Provider value={sources}>
      <CityLayout
        nightMode={nightMode}
        onNightModeChange={changeNightMode}
        compact={compact}
        bar={bar}
        pageScrolls={pageScrolls}
        // The map: put `mapElement` in the page exactly once. It fills its nearest positioned parent.
        mapElement={<div ref={container} className="city-map" data-map-state={mapStatus} />}
        mapStatus={mapStatus}
        usable={usable}
        hasMap={hasMap}
        fallbackReason={mapStatus === 'unsupported' ? mapStatus : failure}
        dataFailed={dataFailed}
        dataFailedText={DATA_FAILED}
        onRetryData={wardsFile.retry}
        skipMap={skipMap}
        controlsRef={controls}
        panelsRef={panels}
        places={inGlasgow ? [...PLACES, ...PLACES_ELSEWHERE.slice(2, 4)] : PLACES_ELSEWHERE}
        onFly={flyTo}
        notices={notices}
        lost={lost}
        onRetryStreets={retryStreets}
        basemapEnabled={MAP_BASEMAP_ENABLED}
        pick={card}
        onClosePick={closePick}
        onMenuOpen={() => setMenuSeen(true)}
        fires={fires}
        onSelectWard={chooseWard}
        flood={flood}
        zones={zones}
        burnt={burnt}
        onShowBurnt={usable && hasMap ? showBurnt : null}
        moving={moving}
        arrivals={arrivals}
        findPlace={(
          <FindPlace
            cities={CITIES_TO_FIND} councils={uk.councils} wards={wardNames} streets={streets} areaNameAt={inGlasgow ? wardNameAt : uk.nameAt} compact={pageScrolls}
            onWanted={() => setStreetsWanted(true)} onShowPlace={usable && hasMap ? onMap(showPlace) : null} onShowStreet={usable && hasMap ? onMap((street) => showFound('street', street)) : null}
            onShowPostcode={usable && hasMap ? onMap(({ text, ...found }) => showFound('postcode', { name: text, ...found })) : null}
          />
        )}
        hours={hours}
        sites={sites}
        onShowSite={usable && hasMap ? (site) => showSign('site', sites.data, site) : null}
        essentials={essentials}
        onShowEssential={usable && hasMap ? (place) => showSign('essential', essentials.data, place) : null}
        engines={engines}
        follow={follow}
        onFollow={followEngine}
        onBeginFire={() => {
          engines.begin();
          announce('Press a place on the map to start a fire there.');
        }}
        onMiddleFire={() => startFire(shownRegion.centre)}
        onStartFire={usable && hasMap ? startFire : null}
        onShowRegion={(region) => show(wardView({ geometry: { type: 'Polygon', coordinates: outlineOf(region) } }), `Showing ${region.name} on the map.`)}
        water={water}
        onShowWater={usable && hasMap ? showWater : null}
        centre={shownRegion.centre}
        wardText={wardText}
        mapErrors={mapErrors}
        uk={uk}
        inGlasgow={inGlasgow}
        onSelectCouncil={chooseCouncil}
        onSelectArea={chooseArea}
        onShow={onShow}
        announcer={<Announcer message={message} />}
      />
    </SourcesContext.Provider>
  );
}
