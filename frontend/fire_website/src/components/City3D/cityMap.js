import { Map as MapLibreMap, NavigationControl, addProtocol, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_BASEMAP_ENABLED } from '../../config';
import { lookAt } from './building/look';
import { CITY_LAYERS } from './cityLayers';
import { BUILDING_LAYERS, TERRAIN_SOURCE, WIDE_BUILDINGS_SOURCES, cityStyle, loadBasemap } from './cityStyle';
import { addEngines } from './engines/enginesOnMap';
import { keepGroundFresh } from './freshGround';
import { addMoving } from './moving/movingLayer';
import { keepNearbyTiles } from './nearbyTiles';
import { pickByKeyboard } from './pickByKeyboard';
import { blockPicker } from './pickRay';
import { TILE_OPTIONS } from './tileOptions';
import { MAX_TILT, tiltAt, tiltFollower } from './tilt';
import { WHOLE_CITY } from './places';
import { turnWithTrackpad } from './turn';
import { LEVELS_ZOOM, levelFinder } from './uk/london';
import { PROTOCOL, answer, hold } from './uk/mapData';
import { formatCamera } from './useCityLocation';
import { COMPACT, PAGE_SCROLLS } from '../glass/useMedia';
import { watchFrames } from '../../smoothness/smoothness';

setWorkerUrl(workerUrl);
addProtocol(PROTOCOL, answer);

const CAMERA_WRITE_MS = 500;
/** How long the card for another part of the country takes to come, where no flight fills the time. */
const CARD_CHANGES_MS = 1500;
/** About a metre: nearer than this to where a flight was to end, nobody has moved the map. */
const LANDED_DEGREES = 1e-5;
// A phone screen has two or three pixels per point. Drawing at 1.5 costs about half as many pixels as 2,
// and at arm's length it looks much the same. A narrow or zoomed desktop window keeps 2.
const PHONE_PIXEL_RATIO = 1.5;
const PHONE = `${COMPACT} and (pointer: coarse)`;
const CONTEXT_LOST_MS = 5_000;
// How long the street tiles may keep the map from being called ready.
const STREETS_WAIT_MS = 10_000;
// No footprint reaches further than this past the tile that holds it (backend/tests checks every one).
const MAX_OVERHANG_M = 200;
/** As far south as a small phone looks when it holds the whole UK above its panel. */
const UK_AND_EUROPE = [[-75, 5], [65, 75]];
/**
 * The map is about Glasgow until it is this much further out than the whole city, in zoom levels, or the city is not in
 * its middle. It has to come some way back in to be about Glasgow again, so that it never flickers.
 */
const [LEAVES_CITY, ENTERS_CITY] = [0.7, 0.4];
/**
 * The middle reaches this much of the map's height upwards. On a phone the glass covers the lower part, and the whole
 * city is framed above it, so that the point in the very middle lies south of the city.
 */
const MIDDLE_UP = 0.2;
/**
 * Terrain only counts once the map leans back. While MapLibre drapes the ground on it, the ground is a picture that is
 * stretched during a zoom and drawn again afterwards, all at once; without it every frame is drawn afresh.
 */
const [HILLS_FROM, HILLS_UNTIL] = [12, 11.7];
const HILLS_REACH = 0.1;
/** How often the page hears where the map is while it moves, so that what comes next is loading before it rests. */
const REGION_MS = 300;
const FINGER_ROOM_PX = 8;
const UK_BUILDINGS = 'uk-buildings';
/** What the street map's tiles give a building whose height nobody has mapped. */
const UNMAPPED_M = 5;
/** So that street tiles that arrive together are coloured together. */
const LEVELS_MS = 200;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Owns the WebGL map. `state` is described in cityLayers.js, without hasStreets, hills, building and levels.
 * `room` gives the padding that a framed ward needs to stay clear of what lies over the map.
 * `onPick` gets { kind: 'block' | 'site' | 'street' | 'hydrant' | 'essential' | 'water' | 'ward' | 'area' | 'council', properties, wardId } or null. For a
 * block also `look`, of building/look.js. Outside Glasgow a block has no uid, and a height only where one is mapped.
 * While `state.engines.placing`, a press goes to `onFire` as [lon, lat] instead. `onFollowEnd` hears that the reader took the map back.
 * `onRegion` gets { zoom, box, centre, middle, inGlasgow } when the map has come to rest, as soon as inGlasgow changes, and
 * now and then on the way. `middle` is that of the map, and `centre` that of the part which nothing covers on a small screen.
 */
export async function createCityMap({
  container, state: initial, camera, signal, room, onPick, onCamera, onRegion, onSourceError, onReady, onContextLost, onFire, onFollowEnd,
}) {
  signal.throwIfAborted();
  let state = { ...initial, hills: false, building: null, levels: null };
  // The street style. It is another host's, so the map is made without it and takes it when it arrives.
  let basemap = null;

  const scrolls = window.matchMedia?.(PAGE_SCROLLS);
  // A camera given as bounds (a ward) is fitted once the map knows its size, before it draws anything.
  const still = camera.bounds ? null : camera;
  const tilt = tiltFollower();
  const map = new MapLibreMap({
    container,
    style: cityStyle(state, null),
    ...still,
    ...TILE_OPTIONS,
    minZoom: 2,
    maxZoom: 19,
    maxPitch: MAX_TILT,
    transformCameraUpdate: tilt.move,
    maxBounds: UK_AND_EUROPE,
    pixelRatio: Math.min(window.devicePixelRatio || 1, window.matchMedia?.(PHONE).matches ? PHONE_PIXEL_RATIO : 2),
    attributionControl: false,
    // One finger scrolls the page when the map is a block in it; two fingers move the map.
    cooperativeGestures: scrolls?.matches ?? false,
    canvasContextAttributes: { antialias: true },
  });
  const moving = addMoving(map);
  watchFrames(map);
  const engines = addEngines(map, { onFollowEnd });
  const gestures = (event) => (event.matches ? map.cooperativeGestures.enable() : map.cooperativeGestures.disable());
  scrolls?.addEventListener('change', gestures);
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
  // The keys are described once, in CityView, for everyone who reaches the map.
  map.getCanvas().setAttribute('aria-label', 'Map of Glasgow and the UK');
  map.getCanvas().setAttribute('aria-describedby', 'city-map-help');

  const addImage = (id) => {
    for (const module of CITY_LAYERS) {
      const image = map.hasImage(id) ? null : module.missingImage?.(id);
      if (image) map.addImage(id, image, { pixelRatio: 2 });
    }
  };
  map.setMissingStyleImageResolver(addImage);
  // While the style with streets is being applied, MapLibre reports here why it refuses it.
  let applyingStreets = false;
  let refused = false;
  let rebuilding = false;
  map.on('error', (event) => {
    if (applyingStreets && !event.sourceId) refused = true;
    // The building sources are one layer to the page, which has one notice for them.
    if (event.sourceId) onSourceError(BUILDING_LAYERS.includes(event.sourceId) ? 'buildings' : event.sourceId);
    else console.warn(event.error);
  });

  // False until the style has loaded, and again while a lost WebGL context has taken it away.
  let styleReady = false;
  let picked = null;
  let flagged = new Set();

  // A block is in one of the building sources; its state is set on all rather than looked up.
  const mark = (uid, value) => {
    for (const source of BUILDING_LAYERS) map.setFeatureState({ source, sourceLayer: 'buildings', id: uid }, value);
  };

  function setPicked(uid, building = null) {
    if (styleReady && picked !== null) mark(picked, { picked: false });
    picked = uid;
    if (styleReady && picked !== null) mark(picked, { picked: true });
    setBuilding(building);
  }

  /** Marks a building of the street map, which has no id of its own, or none. */
  function setBuilding(building) {
    if (building === state.building) return;
    state = { ...state, building };
    if (styleReady) apply();
  }

  function syncFeatureStates() {
    const next = new Set(CITY_LAYERS.flatMap((module) => module.flaggedBlocks?.(state) ?? []));
    for (const uid of flagged) if (!next.has(uid)) mark(uid, { flooded: false });
    for (const uid of next) mark(uid, { flooded: true });
    flagged = next;
    if (picked !== null) mark(picked, { picked: true });
    moving.sync(state);
    engines.sync(state);
  }

  // MapLibre validates the whole style and applies none of it for one fault. A fault in the street style
  // must cost only the streets, so they are dropped and the rest is applied again.
  function setStreets() {
    refused = false;
    applyingStreets = true;
    const { style } = map;
    try {
      map.setStyle(cityStyle(state, basemap), { diff: true });
      // When a step of the diff throws, MapLibre only logs it and rebuilds the style from scratch, later.
      // A fault in the street style would then blank the whole map with nothing reported here.
      if (map.style !== style) {
        rebuilding = true;
        refused = true;
      }
    } catch (error) {
      console.warn(error);
      refused = true;
    } finally {
      applyingStreets = false;
    }
    return !refused;
  }

  function apply() {
    if (!basemap || !setStreets()) {
      const dropped = basemap !== null;
      basemap = null;
      if (rebuilding) {
        rebuilding = false;
        // Replace the style being rebuilt; 'style.load' brings back the block marks once ours is in.
        styleReady = false;
        map.setStyle(cityStyle(state, null), { diff: false });
        onSourceError('openmaptiles');
        return;
      }
      map.setStyle(cityStyle(state, null), { diff: true });
      if (dropped) onSourceError('openmaptiles');
    }
    syncFeatureStates();
  }

  let streetsRequest;
  /** Resolves true when the streets are on the map, or waiting for it to be able to take them. */
  async function loadStreets() {
    streetsRequest?.abort();
    const request = new AbortController();
    streetsRequest = request;
    let loaded;
    try {
      loaded = await loadBasemap(request.signal);
    } catch (error) {
      if (request.signal.aborted) return false;
      console.warn(error);
      onSourceError('openmaptiles');
      return false;
    }
    if (request.signal.aborted) return false;
    basemap = loaded;
    if (styleReady) apply();
    return basemap !== null;
  }

  /** Once the map has settled: whether the street source loaded with no error. Each error brings a notice. */
  function streetsDrawn() {
    const request = streetsRequest;
    return new Promise((resolve) => {
      let failed = false;
      const onError = ({ sourceId }) => {
        if (sourceId === 'openmaptiles') failed = true;
      };
      map.on('error', onError);
      map.once('idle', () => {
        map.off('error', onError);
        // Our own map settles too once MapLibre has refused the style.
        resolve(!failed && basemap !== null && request === streetsRequest);
      });
    });
  }

  /**
   * Takes the streets off, so that their tiles are asked for again, and fetches the style afresh.
   * Resolves true only once the streets have loaded.
   */
  async function retryStreets() {
    if (basemap) {
      basemap = null;
      if (styleReady) apply();
    }
    return await loadStreets() && streetsDrawn();
  }

  // Blocks that overhang their tile stay drawn when it is just out of view.
  function keepOverhangs() {
    // The terrain too: a block stands on the ground of its own tile.
    keepNearbyTiles(map, [...Object.keys(WIDE_BUILDINGS_SOURCES), 'terrain'], {
      metres: MAX_OVERHANG_M, minzoom: Math.min(...Object.values(WIDE_BUILDINGS_SOURCES).map((source) => source.minzoom)),
    });
  }

  let restoring = false;
  // Changing the style before it has loaded rebuilds it and loses feature state. This runs again when
  // MapLibre rebuilds the style after a lost context, with no feature state and a broken drape.
  // MapLibre also fires it inside every setStyle that changes something: apply() handles those itself.
  map.on('style.load', () => {
    if (styleReady) return;
    styleReady = true;
    if (restoring) {
      restoring = false;
      const terrain = map.getTerrain();
      map.setTerrain(null);
      if (terrain) map.setTerrain(terrain);
    }
    flagged = new Set();
    for (const id of CITY_LAYERS.flatMap((module) => module.imageIds ?? [])) addImage(id);
    apply();
    keepOverhangs();
  });

  // The map goes idle once every tile has answered, the streets' too. If those never do, our own tiles are
  // enough, and the ward shapes are not asked about.
  let isReady = false;
  let readyTimer;
  function ready() {
    if (isReady) return;
    isReady = true;
    clearTimeout(readyTimer);
    map.off('render', readyWithoutStreets);
    onReady();
  }
  function readyWithoutStreets() {
    if (styleReady && [...BUILDING_LAYERS, 'terrain'].every((id) => map.isSourceLoaded(id))) ready();
  }
  map.once('idle', ready);
  readyTimer = setTimeout(() => {
    map.on('render', readyWithoutStreets);
    readyWithoutStreets();
  }, STREETS_WAIT_MS);

  const pickable = Object.assign({}, ...CITY_LAYERS.map((module) => module.pickable));
  const blockAt = blockPicker(map, BUILDING_LAYERS);
  const ukBuildingAt = blockPicker(map, [UK_BUILDINGS], 'render_height');
  const hitsAt = (point, kinds) => map.queryRenderedFeatures(point, {
    layers: Object.keys(pickable).filter((id) => kinds.includes(pickable[id]) && map.getLayer(id)),
  });

  const SIGNS = ['site', 'hydrant', 'essential'];
  /** What of `kinds` is at a point, with room around it for a finger. */
  function hitsAround({ x, y }, kinds) {
    const room = [[x - FINGER_ROOM_PX, y - FINGER_ROOM_PX], [x + FINGER_ROOM_PX, y + FINGER_ROOM_PX]];
    return hitsAt([x, y], kinds)[0] ?? hitsAt(room, kinds)[0] ?? null;
  }

  /** What a press on a building says: { mark, properties, look }, or null. */
  function buildingAt(point, lngLat) {
    const found = state.elsewhere ? ukBuildingAt(point, lngLat) : blockAt(point, lngLat);
    if (!found) return null;
    const { properties, geometry, part } = found;
    if (!state.elsewhere) return { mark: null, properties, look: lookAt(map, geometry, { whole: true }) };
    const { render_height: height, render_min_height: base = 0 } = properties;
    return {
      mark: { part, height, base },
      properties: { height: height === UNMAPPED_M ? null : height },
      look: lookAt(map, part, { whole: false }),
    };
  }

  function pickAt({ point, lngLat }) {
    if (!styleReady) return;
    if (state.engines?.placing) {
      onFire(lngLat.toArray());
      return;
    }
    /** What does not show is still in the style, so that it can fade in. */
    const hits = hitsAt(point, state.uk?.shown ? ['area', 'council'] : ['ward']);
    const ward = hits.find((hit) => pickable[hit.layer.id] === 'ward');
    const site = hitsAround(point, SIGNS);
    const block = site ? null : buildingAt(point, lngLat);
    const street = block ? null : hitsAround(point, ['street']);
    const ground = site || block || street ? null : hitsAt(point, ['water', 'burnt'])[0];
    const [place] = hits.filter((hit) => ['area', 'council'].includes(pickable[hit.layer.id]));
    setPicked(block?.properties.uid ?? null, block?.mark);
    if (site) onPick({ kind: pickable[site.layer.id], properties: { ...site.properties, at: site.geometry.coordinates }, wardId: null });
    else if (block) onPick({ kind: 'block', properties: block.properties, look: block.look, wardId: block.properties.ward_id ?? null });
    else if (street) onPick({ kind: 'street', properties: { at: [lngLat.lng, lngLat.lat], id: street.properties.id }, wardId: null });
    else if (ground) onPick({ kind: pickable[ground.layer.id], properties: { ...ground.properties, id: ground.id, at: lngLat.toArray() }, wardId: null });
    else if (place) onPick({ kind: pickable[place.layer.id], properties: { ...place.properties, at: lngLat.toArray() }, wardId: null });
    else onPick(ward ? { kind: 'ward', properties: ward.properties, wardId: ward.properties.ward_id } : null);
  }
  map.on('click', pickAt);
  pickByKeyboard(map, { middle: sightMiddle, onPick: pickAt });
  map.on('mousemove', ({ point, lngLat }) => {
    // Mid-flight every picture is new, and its blocks would be read again for each.
    if (!styleReady || map.isMoving()) return;
    /** Outside Glasgow MapLibre's own answer will do: it is quick, and only the arrow depends on it. */
    const onBuilding = () => (state.elsewhere
      ? map.getLayer(UK_BUILDINGS) && map.queryRenderedFeatures(point, { layers: [UK_BUILDINGS] }).length > 0 : blockAt(point, lngLat));
    map.getCanvas().style.cursor = hitsAt(point, ['site', 'street', ...SIGNS.slice(1), 'water']).length || onBuilding() ? 'pointer' : '';
  });

  function cameraOf({ bounds, ...rest }) {
    if (!bounds) return { pitch: tiltAt(rest.zoom), ...rest };
    const { zoomOut = 0, reach = 0, clear = {}, ...view } = rest;
    let fitting = { padding: { ...room(), ...clear }, bearing: view.bearing };
    let fitted = map.cameraForBounds(bounds, fitting);
    /** In a small window the pieces over the map can leave no room at all. */
    if (!fitted) {
      fitting = { bearing: view.bearing };
      fitted = map.cameraForBounds(bounds, fitting);
    }
    const fit = fitted.zoom - zoomOut;
    const zoom = fit < reach && fit > reach - 1 ? reach : fit;
    /** Drawn back from its own middle, a frame would shrink towards the middle of the screen, which can lie under a card. */
    const framed = zoom < fitted.zoom ? map.cameraForBounds(bounds, { ...fitting, maxZoom: zoom }) ?? fitted : fitted;
    return { ...framed, zoom, pitch: tiltAt(zoom), ...view };
  }
  if (!still) map.jumpTo(cameraOf(camera));
  /** The frame that the map opened on, and the room it was fitted to: the pieces over the map fill only later. */
  let opened = camera.bounds && !still ? { began: JSON.stringify(room()), landing: cameraOf(camera) } : null;
  const rest = () => tilt.rest({ zoom: map.getZoom(), pitch: map.getPitch() });
  rest();

  const cameraNow = () => {
    const { lng, lat } = map.getCenter();
    return formatCamera({ center: [lng, lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
  };
  let cameraTimer;
  let lastCamera = cameraNow();
  map.on('moveend', () => {
    rest();
    clearTimeout(cameraTimer);
    cameraTimer = setTimeout(() => {
      // Another flight has begun, and ends with an event of its own.
      if (map.isMoving()) return;
      const at = cameraNow();
      if (at === lastCamera) return;
      lastCamera = at;
      onCamera(at);
    }, CAMERA_WRITE_MS);
  });

  const [[west, south], [east, north]] = WHOLE_CITY.bounds;
  let wholeCityZoom;
  let inGlasgow = null;
  function measureCity() {
    wholeCityZoom = map.cameraForBounds(WHOLE_CITY.bounds, { padding: room() })?.zoom ?? 10;
  }
  function isInGlasgow() {
    const { lng, lat } = map.getCenter();
    const [zoom, turned] = [map.getZoom(), map.getBearing() * Math.PI / 180];
    const up = MIDDLE_UP * map.getCanvas().clientHeight * 360 / (512 * 2 ** zoom);
    const above = [lng + up * Math.sin(turned), lat + up * Math.cos(turned) * Math.cos(lat * Math.PI / 180)];
    const holds = ([x, y]) => x >= west && x <= east && y >= south && y <= north;
    const out = inGlasgow === false ? ENTERS_CITY : LEAVES_CITY;
    return zoom >= wholeCityZoom - out && (holds([lng, lat]) || holds(above));
  }
  /** In pixels. On a small screen the glass hides the lower half, so what the reader looks at is above the middle of the map. */
  function sightMiddle() {
    const { clientWidth, clientHeight } = map.getCanvas();
    const { top, bottom } = window.matchMedia?.(COMPACT).matches ? room() : { top: 0, bottom: 0 };
    return [clientWidth / 2, (top + clientHeight - bottom) / 2];
  }
  function tellRegion() {
    inGlasgow = isInGlasgow();
    const middle = map.getCenter().toArray();
    toldAt = performance.now();
    const centre = window.matchMedia?.(COMPACT).matches ? map.unproject(sightMiddle()).toArray() : middle;
    onRegion({ zoom: map.getZoom(), box: map.getBounds().toArray().flat(), centre, middle, inGlasgow });
  }
  let toldAt = 0;
  measureCity();
  tellRegion();
  map.on('resize', measureCity);
  map.on('move', () => {
    const late = !inGlasgow && performance.now() - toldAt > REGION_MS;
    if (late || isInGlasgow() !== inGlasgow) tellRegion();
  });
  map.on('moveend', tellRegion);

  function hasHills() {
    const { lng, lat } = map.getCenter();
    const [left, bottom, right, top] = TERRAIN_SOURCE.bounds;
    return map.getZoom() >= (state.hills ? HILLS_UNTIL : HILLS_FROM) && lng >= left - HILLS_REACH && lng <= right + HILLS_REACH
      && lat >= bottom - HILLS_REACH && lat <= top + HILLS_REACH;
  }
  function raiseHills() {
    const hills = hasHills();
    if (hills === state.hills) return;
    state = { ...state, hills };
    if (styleReady) apply();
  }
  raiseHills();
  map.on('move', raiseHills);
  keepGroundFresh(map);
  turnWithTrackpad(map);

  /**
   * Colours the buildings of the street map that have a level, once the map rests or more of them have arrived. Not
   * while it moves, which would make it stutter, and not at 'idle': a map with something moving on it never is.
   */
  const levelShapes = levelFinder();
  let levelsTimer;
  function colourLevels() {
    levelsTimer = undefined;
    if (!styleReady || map.isMoving()) return;
    const listed = map.getZoom() >= LEVELS_ZOOM && map.getLayer(UK_BUILDINGS) ? state.uk?.listed : null;
    if (!listed && !state.levels) return;
    const shapes = listed && levelShapes(map.querySourceFeatures('openmaptiles', { sourceLayer: 'building', validate: false }), listed);
    state = { ...state, levels: shapes && hold('levels', shapes) };
    apply();
  }
  const colourSoon = () => {
    if (state.uk?.listed || state.levels) levelsTimer ??= setTimeout(colourLevels, LEVELS_MS);
  };
  map.on('moveend', colourSoon);
  map.on('data', ({ sourceId, tile }) => {
    if (tile && sourceId === 'openmaptiles') colourSoon();
  });

  let lostTimer;
  map.on('webglcontextlost', () => {
    styleReady = false;
    lostTimer = setTimeout(onContextLost, CONTEXT_LOST_MS);
  });
  map.on('webglcontextrestored', () => {
    restoring = true;
    clearTimeout(lostTimer);
  });

  /** On a small screen a place comes to rest in the middle of what the glass leaves free, unless `target` says where. */
  function inSight(target) {
    if (target.bounds || target.offset || !window.matchMedia?.(COMPACT).matches) return target;
    const { top, bottom } = room();
    return { ...target, offset: [0, (top - bottom) / 2] };
  }

  /**
   * The card for another part of the country can be wider or higher than the one the flight began with, and lie over what
   * was to be seen. So a frame is fitted again where it landed, unless someone has moved the map since.
   */
  function fitAgain(target, began, landing) {
    const { lng, lat } = map.getCenter();
    const [x, y] = [landing.center.lng ?? landing.center[0], landing.center.lat ?? landing.center[1]];
    const stayed = Math.abs(lng - x) < LANDED_DEGREES && Math.abs(lat - y) < LANDED_DEGREES;
    if (!stayed || JSON.stringify(room()) === began) return;
    tilt.pause();
    map.easeTo({ ...cameraOf(target), duration: reducedMotion() ? 0 : 600 });
  }

  /**
   * Fits the opening frame to the room there is now, for as long as nobody has moved the map away from it. At once
   * and without a word to the link: the reader has not moved anything.
   */
  function fitOpening() {
    if (!opened) return;
    const { lng, lat } = map.getCenter();
    const [x, y] = [opened.landing.center.lng ?? opened.landing.center[0], opened.landing.center.lat ?? opened.landing.center[1]];
    if (Math.abs(lng - x) >= LANDED_DEGREES || Math.abs(lat - y) >= LANDED_DEGREES) {
      opened = null;
      return;
    }
    const began = JSON.stringify(room());
    if (began === opened.began) return;
    opened = { began, landing: cameraOf(camera) };
    tilt.pause();
    map.jumpTo(opened.landing);
    lastCamera = cameraNow();
  }

  let landed;
  let landingTimer;
  function fly(target) {
    opened = null;
    const next = cameraOf(inSight(target));
    const began = JSON.stringify(room());
    clearTimeout(landingTimer);
    if (landed) map.off('moveend', landed);
    landed = null;
    tilt.pause();
    if (reducedMotion()) {
      if (next.offset) map.easeTo({ ...next, duration: 0 });
      else map.jumpTo(next);
      if (target.bounds) landingTimer = setTimeout(() => fitAgain(target, began, next), CARD_CHANGES_MS);
      return;
    }
    map.flyTo({ ...next, duration: 2600, essential: false });
    if (!target.bounds) return;
    landed = () => fitAgain(target, began, next);
    map.once('moveend', landed);
  }

  /** Moves the map when a place lies outside of these sides, in pixels from its top left corner. */
  function reveal(place, { left = -Infinity, right = Infinity, bottom = Infinity }) {
    const { x, y } = map.project(place);
    const by = [Math.max(0, x - right) + Math.min(0, x - left), Math.max(0, y - bottom)];
    if (by[0] || by[1]) map.panBy(by, { duration: reducedMotion() ? 0 : 500 });
  }

  if (MAP_BASEMAP_ENABLED) loadStreets();

  return {
    map,
    fly,
    fitOpening,
    reveal,
    setPicked,
    retryStreets,
    follow: engines.follow,
    update(next) {
      state = { ...next, hills: state.hills, building: state.building, levels: next.uk?.listed ? state.levels : null };
      if (styleReady) apply();
      colourSoon();
    },
    remove() {
      streetsRequest?.abort();
      clearTimeout(cameraTimer);
      clearTimeout(landingTimer);
      clearTimeout(readyTimer);
      clearTimeout(lostTimer);
      clearTimeout(levelsTimer);
      scrolls?.removeEventListener('change', gestures);
      moving.remove();
      engines.remove();
      map.remove();
    },
  };
}
