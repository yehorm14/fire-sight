import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCityMap } from './cityMap';
import { loadBasemap } from './cityStyle';
import { TILT, tiltAt } from './tilt';
import { readBorough } from './uk/london';
import { answer } from './uk/mapData';
import { COMPACT, PAGE_SCROLLS } from '../glass/useMedia';

const made = vi.hoisted(() => ({ map: null }));
const blockAt = vi.hoisted(() => vi.fn());
const ukBuildingAt = vi.hoisted(() => vi.fn(() => null));
vi.mock('./pickRay', () => ({ blockPicker: (_, [id]) => (id === 'uk-buildings' ? ukBuildingAt : blockAt), mercator: vi.fn() }));
const moving = vi.hoisted(() => ({ sync: vi.fn(), remove: vi.fn() }));
vi.mock('./moving/movingLayer', () => ({ addMoving: () => moving }));
const engines = vi.hoisted(() => ({ sync: vi.fn(), follow: vi.fn(), remove: vi.fn() }));
vi.mock('./engines/enginesOnMap', () => ({ addEngines: () => engines }));
vi.mock('./building/look', () => ({ lookAt: () => 'look' }));
const config = vi.hoisted(() => ({ MAP_BASEMAP_ENABLED: false }));
// Enough of MapLibre to drive the events: feature state and the style go when the context is lost,
// and setStyle fires style.load before it returns whenever the diff changes something.
vi.mock('maplibre-gl', () => ({
  setWorkerUrl: () => {},
  addProtocol: () => {},
  NavigationControl: class {},
  Map: class {
    handlers = {};
    states = new Map();
    style = {};
    terrain = { source: 'terrain' };
    calls = [];
    constructor({ style, ...options }) { made.map = this; this.sheet = style; this.options = options; }
    on(type, handler) { (this.handlers[type] ??= []).push(handler); }
    once(type, handler) {
      const only = (event) => {
        this.handlers[type] = this.handlers[type].filter((known) => known !== only);
        handler(event);
      };
      this.on(type, only);
    }
    off(type, handler) { this.handlers[type] = (this.handlers[type] ?? []).filter((known) => known !== handler); }
    emit(type, event) { for (const handler of [...this.handlers[type] ?? []]) handler(event); }
    loaded() { if (!this.style || this.style.loading) throw new TypeError('the style is gone'); }
    finishRebuild() { this.sheet = this.style.sheet; this.style = {}; this.emit('style.load'); }
    setStyle(sheet, { diff } = {}) {
      // As MapLibre does without a diff, or when a step of one throws: a new style, loaded later.
      if (diff === false || sheet.streets === 'unbuildable') {
        this.style = { sheet, loading: true };
        this.states.clear();
        return;
      }
      this.loaded();
      if (JSON.stringify(sheet) === JSON.stringify(this.sheet)) return;
      // As MapLibre does with a style that fails validation: it reports why and changes nothing.
      if (sheet.streets === 'faulty') {
        this.emit('error', { error: new Error('layers[4]: source "other" not found') });
        return;
      }
      this.sheet = sheet;
      this.emit('style.load');
    }
    sources = new Set();
    setFeatureState({ source, id }, state) {
      this.loaded();
      this.sources.add(source);
      this.states.set(id, { ...this.states.get(id), ...state });
    }
    getTerrain() { return this.terrain; }
    setTerrain(terrain) { this.loaded(); this.calls.push(terrain); this.terrain = terrain; }
    lose() { this.style = null; this.states.clear(); this.emit('webglcontextlost'); }
    restore() { this.style = {}; this.emit('webglcontextrestored'); this.emit('style.load'); }
    addControl() {}
    jumpTo = vi.fn();
    flyTo = vi.fn();
    easeTo = vi.fn();
    cameraForBounds = vi.fn(() => ({ center: [-4.25, 55.85], zoom: 13, bearing: 0 }));
    cooperativeGestures = { enable: vi.fn(), disable: vi.fn() };
    setMissingStyleImageResolver() {}
    images = new Set();
    hasImage(id) { return this.images.has(id); }
    addImage(id) { this.images.add(id); }
    canvasHandlers = {};
    canvas = {
      clientWidth: 390, clientHeight: 800, style: {}, setAttribute: () => {}, append: (...added) => this.added.push(...added),
      addEventListener: (type, handler) => (this.canvasHandlers[type] ??= []).push(handler),
    };
    added = [];
    tell(type, event) { for (const handler of this.canvasHandlers[type] ?? []) handler({ preventDefault() {}, ...event }); }
    project({ toArray }) { const [lng, lat] = toArray(); return { x: Math.round((lng - this.centre.lng) * 1000) + 195, y: 400 - Math.round((lat - this.centre.lat) * 1000) }; }
    getCanvas() { return this.canvas; }
    getCanvasContainer() { return this.canvas; }
    moving = false;
    isMoving() { return this.moving; }
    getLayer(id) { return { id }; }
    unanswered = new Set();
    isSourceLoaded(id) { return !this.unanswered.has(id); }
    hits = [];
    queryRenderedFeatures(point, { layers }) { return this.hits.filter(({ layer }) => layers.includes(layer.id)); }
    drawn = [];
    querySourceFeatures() { return this.drawn; }
    centre = { lng: -4.25, lat: 55.86 };
    zoom = 16;
    getCenter() { return { ...this.centre, toArray: () => [this.centre.lng, this.centre.lat] }; }
    /** A thousand pixels to a degree, north up. */
    unproject([x, y]) { return { toArray: () => [this.centre.lng + (x - 195) / 1000, this.centre.lat - (y - 400) / 1000] }; }
    getZoom() { return this.zoom; }
    getBounds() { return { toArray: () => [[-5, 55], [-4, 56]] }; }
    pitch = 60;
    getPitch() { return this.pitch; }
    bearing = 0;
    getBearing() { return this.bearing; }
    remove() {}
  },
}));
vi.mock('../../config', () => config);
vi.mock('./cityStyle', () => ({
  TERRAIN_SOURCE: { bounds: [-4.5, 55.7, -4, 56] },
  BUILDING_LAYERS: ['buildings', 'buildings-wide'],
  WIDE_BUILDINGS_SOURCES: { 'buildings-wide': { minzoom: 12 } },
  cityStyle: ({ hills, building, levels, ...state }, basemap) => ({ ...state, ...(building ? { building } : {}), ...(levels ? { levels } : {}), ...(hills ? { terrain: true } : {}), ...(basemap ? { streets: basemap.name } : {}) }), loadBasemap: vi.fn(),
}));
vi.mock('./cityLayers', () => ({ CITY_LAYERS: [{
  flaggedBlocks: (state) => state.flooded, imageIds: ['stripe-a'], missingImage: () => ({}), pickable: { wards: 'ward', signs: 'site', hydrants: 'hydrant', lochs: 'water', heather: 'burnt', 'uk-area': 'area', 'uk-council': 'council' },
}] }));

const media = { matches: false, touch: true, scrolls: false, listeners: new Set() };
beforeEach(() => {
  vi.useFakeTimers();
  media.matches = false;
  media.touch = true;
  media.scrolls = false;
  media.listeners.clear();
  config.MAP_BASEMAP_ENABLED = false;
  vi.mocked(loadBasemap).mockReset();
  vi.stubGlobal('matchMedia', (query) => ({
    get matches() {
      if (query === PAGE_SCROLLS) return media.scrolls;
      return media.matches && (media.touch || !query.includes('pointer: coarse'));
    },
    addEventListener: (_, listener) => media.listeners.add(listener),
    removeEventListener: (_, listener) => media.listeners.delete(listener),
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const room = () => ({ top: 72, right: 24, bottom: 156, left: 280 });

async function start() {
  const callbacks = { room, onPick: vi.fn(), onCamera: vi.fn(), onRegion: vi.fn(), onContextLost: vi.fn(), onReady: vi.fn() };
  const city = await createCityMap({
    container: null, state: { flooded: ['a'] }, camera: {}, signal: new AbortController().signal, ...callbacks,
  });
  made.map.emit('style.load');
  city.setPicked('b');
  return { city, map: made.map, ...callbacks };
}

it('adds the images the layers name before anything asks for them, and again to a rebuilt style', async () => {
  const { map } = await start();
  expect([...map.images]).toEqual(['stripe-a']);
  map.images.clear();
  map.lose();
  map.restore();
  expect([...map.images]).toEqual(['stripe-a']);
});

it('rebuilds the terrain and the block marks after a lost context', async () => {
  const { map, onContextLost } = await start();
  map.lose();
  map.restore();
  expect(map.calls).toEqual([null, { source: 'terrain' }]);
  expect(Object.fromEntries(map.states)).toEqual({ a: { flooded: true }, b: { picked: true } });
  // A block may be in either building source.
  expect([...map.sources]).toEqual(['buildings', 'buildings-wide']);
  vi.advanceTimersByTime(60_000);
  expect(onContextLost).not.toHaveBeenCalled();
});

it('keeps changes made while the context is lost and ignores clicks', async () => {
  const { city, map, onPick } = await start();
  map.lose();
  city.update({ flooded: ['c'] });
  city.setPicked('d');
  map.emit('click', { point: {} });
  map.emit('mousemove', { point: {} });
  expect(onPick).not.toHaveBeenCalled();
  map.restore();
  expect(Object.fromEntries(map.states)).toEqual({ c: { flooded: true }, d: { picked: true } });
});

it('clears the marks of blocks that leave the flood scenario', async () => {
  const { city, map } = await start();
  const setStyle = vi.spyOn(map, 'setStyle');
  city.update({ flooded: ['c'] });
  expect(Object.fromEntries(map.states)).toEqual({ a: { flooded: false }, b: { picked: true }, c: { flooded: true } });
  city.update({ flooded: [] });
  expect(map.states.get('c')).toEqual({ flooded: false });
  expect(setStyle).toHaveBeenCalledTimes(2);
  map.lose();
  map.restore();
  city.update({ flooded: ['a'] });
  city.update({ flooded: [] });
  expect(map.states.get('a')).toEqual({ flooded: false });
});

it('gives up on a context that does not come back', async () => {
  const { map, onContextLost } = await start();
  map.lose();
  vi.advanceTimersByTime(5_000);
  expect(onContextLost).toHaveBeenCalledTimes(1);
});

it('leaves one finger to the page only where the page scrolls', async () => {
  media.matches = true;
  media.scrolls = true;
  const { map } = await start();
  expect(map.options.cooperativeGestures).toBe(true);
});

it('gives one finger to the map on a phone, where it fills the screen', async () => {
  media.matches = true;
  vi.stubGlobal('devicePixelRatio', 3);
  const { map } = await start();
  expect(map.options.cooperativeGestures).toBe(false);
  // A phone draws at 1.5, not at its own 3 or at the cap of 2 that a laptop screen gets.
  expect(map.options.pixelRatio).toBe(1.5);
});

it('never lets MapLibre slice the tiles, which would cut blocks that reach past their tile', async () => {
  const { map } = await start();
  // The option has to be present and undefined: left out, MapLibre's default of 4 applies.
  expect(Object.hasOwn(map.options, 'zoomLevelsToOverscale')).toBe(true);
  expect(map.options.zoomLevelsToOverscale).toBeUndefined();
});

it('picks a block over its ward, and else the ward', async () => {
  const { map, onPick } = await start();
  const ward = { layer: { id: 'wards' }, properties: { ward_id: 'w' } };
  const block = { properties: { uid: 'NS56NE_1', ward_id: 'v' } };
  blockAt.mockReturnValue(block);
  map.hits = [ward];
  map.emit('click', { point: 'p', lngLat: 'g' });
  expect(blockAt).toHaveBeenLastCalledWith('p', 'g');
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'block', properties: block.properties, look: 'look', wardId: 'v' });
  expect(map.states.get('NS56NE_1')).toEqual({ picked: true });
  blockAt.mockReturnValue(null);
  map.hits = [ward];
  map.emit('click', { point: {} });
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'ward', properties: ward.properties, wardId: 'w' });
  expect(map.states.get('NS56NE_1')).toEqual({ picked: false });
  map.hits = [];
  map.emit('click', { point: {} });
  expect(onPick).toHaveBeenLastCalledWith(null);
});

it('picks what is in the middle on Enter or Space, in the part that nothing covers on a small screen, and shows where that is', async () => {
  const { map, onPick } = await start();
  const block = { properties: { uid: 'NS56NE_1', ward_id: 'v' } };
  blockAt.mockReturnValue(block);
  const aim = map.added.find(({ className }) => className === 'city-aim');
  expect(aim.hidden).toBe(true);
  map.tell('keyup', { key: 'Tab' });
  expect([aim.hidden, aim.style.top]).toEqual([false, '400px']);
  map.tell('keydown', { key: 'Enter' });
  expect(blockAt).toHaveBeenLastCalledWith({ x: 195, y: 400 }, expect.anything());
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'block', properties: block.properties, look: 'look', wardId: 'v' });
  media.matches = true;
  map.tell('keydown', { key: ' ' });
  expect(blockAt).toHaveBeenLastCalledWith({ x: 195, y: 358 }, expect.anything());
  expect(aim.style.top).toBe('358px');
  expect(onPick).toHaveBeenCalledTimes(2);
  map.tell('keydown', { key: 'Enter', repeat: true });
  map.tell('keydown', { key: 'ArrowUp' });
  expect(onPick).toHaveBeenCalledTimes(2);
  map.tell('blur');
  expect(aim.hidden).toBe(true);
  /** The end of the Enter that chose a place from the search, and sent the keyboard here. */
  map.tell('keyup', { key: 'Enter' });
  expect(aim.hidden).toBe(true);
  blockAt.mockReturnValue(null);
});

it('moves the map until a pressed place lies clear of the card, and no further than that', async () => {
  const { city, map } = await start();
  map.project = () => ({ x: 300, y: 200 });
  map.panBy = vi.fn();
  city.reveal([0, 0], { left: 200, right: 400, bottom: 250 });
  expect(map.panBy).not.toHaveBeenCalled();
  city.reveal([0, 0], { left: 390 });
  expect(map.panBy).toHaveBeenLastCalledWith([-90, 0], expect.anything());
  city.reveal([0, 0], { right: 250, bottom: 150 });
  expect(map.panBy).toHaveBeenLastCalledWith([50, 50], expect.anything());
});

it('picks a sign over the block it stands on, and near enough for a finger', async () => {
  const { map, onPick } = await start();
  const sign = { layer: { id: 'signs' }, properties: { kind: 'fire', name: 'Calton Fire Station' }, geometry: { coordinates: [-4.22, 55.85] } };
  blockAt.mockReturnValue({ properties: { uid: 'NS56NE_1', ward_id: 'v' } });
  const query = vi.spyOn(map, 'queryRenderedFeatures').mockImplementation((point, { layers }) => (Array.isArray(point[0]) && layers.includes('signs') ? [sign] : []));
  map.emit('click', { point: { x: 100, y: 50 } });
  expect(query).toHaveBeenCalledWith([[92, 42], [108, 58]], expect.anything());
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'site', properties: { ...sign.properties, at: [-4.22, 55.85] }, wardId: null });
});

it('picks a hydrant like a sign, and open water only where nothing stands on it', async () => {
  const { map, onPick } = await start();
  const hydrant = { layer: { id: 'hydrants' }, properties: { type: 'pillar' }, geometry: { coordinates: [-2.1, 57.1] } };
  const loch = { layer: { id: 'lochs' }, id: 12, properties: { name: 'Loch Ness' }, geometry: { type: 'Polygon' } };
  const area = { layer: { id: 'uk-area' }, properties: { area: 'S01' } };
  let shown = [hydrant, loch, area];
  vi.spyOn(map, 'queryRenderedFeatures').mockImplementation((_, { layers }) => shown.filter(({ layer }) => layers.includes(layer.id)));
  const click = () => map.emit('click', { point: { x: 100, y: 50 }, lngLat: { toArray: () => [-4.4, 57.3] } });
  blockAt.mockReturnValue(null);
  click();
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'hydrant', properties: { type: 'pillar', at: [-2.1, 57.1] }, wardId: null });
  shown = [{ layer: { id: 'heather' }, id: 0, properties: { by: 'hand' }, geometry: { type: 'Polygon' } }, area];
  click();
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'burnt', properties: { by: 'hand', id: 0, at: [-4.4, 57.3] }, wardId: null });
  shown = [loch, area];
  click();
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'water', properties: { name: 'Loch Ness', id: 12, at: [-4.4, 57.3] }, wardId: null });
});

it('shows a hand over a block, but looks for none while the map moves', async () => {
  const { map } = await start();
  blockAt.mockReturnValue({});
  map.emit('mousemove', { point: {} });
  expect(map.canvas.style.cursor).toBe('pointer');
  blockAt.mockClear();
  map.moving = true;
  map.emit('mousemove', { point: {} });
  expect(blockAt).not.toHaveBeenCalled();
  map.moving = false;
  blockAt.mockReturnValue(null);
  map.emit('mousemove', { point: {} });
  expect(map.canvas.style.cursor).toBe('');
});

it('reports the camera once the map is still, not in the middle of the next flight', async () => {
  const { map, onCamera } = await start();
  map.emit('moveend');
  map.moving = true;
  vi.advanceTimersByTime(1000);
  expect(onCamera).not.toHaveBeenCalled();
  map.moving = false;
  map.pitch = 50;
  map.emit('moveend');
  vi.advanceTimersByTime(1000);
  expect(onCamera).toHaveBeenCalledWith('55.86000,-4.25000,16.00,50,0');
});

it('reports a failed tile of any building source as the buildings', async () => {
  const onSourceError = vi.fn();
  await createCityMap({
    container: null, state: {}, camera: {}, signal: new AbortController().signal, room, onRegion: vi.fn(), onSourceError,
  });
  for (const sourceId of ['buildings', 'buildings-wide', 'terrain']) made.map.emit('error', { sourceId });
  expect(onSourceError.mock.calls).toEqual([['buildings'], ['buildings'], ['terrain']]);
});

it('fits a ward given as bounds before drawing, and flies to it later', async () => {
  const bounds = [[-4.3, 55.8], [-4.2, 55.9]];
  const view = { bounds, bearing: 0, zoomOut: 0.2 };
  const city = await createCityMap({
    container: null, state: {}, camera: view, signal: new AbortController().signal, room, onRegion: vi.fn(),
  });
  expect(made.map.options.center).toBeUndefined();
  const framed = { center: [-4.25, 55.85], zoom: 12.8, pitch: tiltAt(12.8), bearing: 0 };
  expect(made.map.jumpTo).toHaveBeenCalledWith(framed);
  expect(made.map.cameraForBounds).toHaveBeenCalledWith(bounds, { padding: room(), bearing: 0 });
  city.fly(view);
  expect(made.map.flyTo).toHaveBeenCalledWith(expect.objectContaining(framed));
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  made.map.jumpTo.mockClear();
  city.fly(view);
  expect(made.map.jumpTo).toHaveBeenCalledWith(framed);
  expect(made.map.flyTo).toHaveBeenCalledTimes(1);
});

it('keeps a frame that is drawn back in the middle of the room, not of the screen', async () => {
  const { city, map } = await start();
  const bounds = [[-4.3, 55.8], [-4.2, 55.9]];
  map.cameraForBounds.mockImplementation((box, { maxZoom }) => ({ center: maxZoom ? [-4.25, 55.84] : [-4.25, 55.85], zoom: maxZoom ?? 13, bearing: 0 }));
  city.fly({ bounds, bearing: 0, zoomOut: 0.35 });
  expect(map.cameraForBounds).toHaveBeenLastCalledWith(bounds, { padding: room(), bearing: 0, maxZoom: 12.65 });
  expect(map.flyTo.mock.lastCall[0]).toMatchObject({ center: [-4.25, 55.84], zoom: 12.65 });
});

it('fits the frame it opened on again once the pieces over the map have grown, unless the reader has moved on', async () => {
  let bottom = 156;
  const view = { bounds: [[-8.2, 49.9], [1.8, 60.9]], bearing: 0 };
  const onCamera = vi.fn();
  const city = await createCityMap({
    container: null, state: {}, camera: view, signal: new AbortController().signal,
    room: () => ({ ...room(), bottom }), onRegion: vi.fn(), onCamera,
  });
  const { map } = made;
  map.centre = { lng: -4.25, lat: 55.85 };
  map.jumpTo.mockClear();
  city.fitOpening();
  expect(map.jumpTo).not.toHaveBeenCalled();

  bottom = 240;
  city.fitOpening();
  expect(map.cameraForBounds).toHaveBeenLastCalledWith(view.bounds, { padding: { ...room(), bottom: 240 }, bearing: 0 });
  expect(map.jumpTo).toHaveBeenCalledTimes(1);
  city.fitOpening();
  expect(map.jumpTo).toHaveBeenCalledTimes(1);
  /** The link of a page that nobody has moved stays as it was. */
  map.emit('moveend');
  vi.advanceTimersByTime(1000);
  expect(onCamera).not.toHaveBeenCalled();

  bottom = 300;
  map.centre = { lng: -1.5, lat: 53.8 };
  city.fitOpening();
  expect(map.jumpTo).toHaveBeenCalledTimes(1);
  map.centre = { lng: -4.25, lat: 55.85 };
  city.fitOpening();
  expect(map.jumpTo).toHaveBeenCalledTimes(1);
});

it('may reach far enough south for a small phone to hold the whole UK above its panel', async () => {
  await start();
  const [[, south], [, north]] = made.map.options.maxBounds;
  expect(south).toBeLessThanOrEqual(5);
  expect(north).toBeGreaterThanOrEqual(75);
});

it('leaves the opening frame for good once the map is sent somewhere else', async () => {
  let bottom = 156;
  const city = await createCityMap({
    container: null, state: {}, camera: { bounds: [[-8.2, 49.9], [1.8, 60.9]], bearing: 0 }, signal: new AbortController().signal,
    room: () => ({ ...room(), bottom }), onRegion: vi.fn(), onCamera: vi.fn(),
  });
  made.map.centre = { lng: -4.25, lat: 55.85 };
  city.fly({ center: [-1.5479, 53.7974], zoom: 11.8 });
  bottom = 240;
  made.map.jumpTo.mockClear();
  city.fitOpening();
  expect(made.map.jumpTo).not.toHaveBeenCalled();
});

it('has no frame to fit again where it opened on a camera of its own', async () => {
  const { map, city } = await start();
  map.jumpTo.mockClear();
  city.fitOpening();
  expect(map.jumpTo).not.toHaveBeenCalled();
});

it('brings a place to the middle of what a small screen leaves clear, unless it is told where', async () => {
  const { map, city } = await start();
  const leeds = { center: [-1.5479, 53.7974], zoom: 11.8 };
  city.fly(leeds);
  expect(map.flyTo.mock.lastCall[0]).not.toHaveProperty('offset');
  vi.stubGlobal('matchMedia', (query) => ({ matches: query === COMPACT }));
  city.fly(leeds);
  expect(map.flyTo.mock.lastCall[0]).toMatchObject({ ...leeds, offset: [0, -42] });
  city.fly({ ...leeds, offset: [0, -240] });
  expect(map.flyTo.mock.lastCall[0].offset).toEqual([0, -240]);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  map.jumpTo.mockClear();
  city.fly(leeds);
  expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ ...leeds, offset: [0, -42], duration: 0 }));
  expect(map.jumpTo).not.toHaveBeenCalled();
});

it('fits a frame again when the card has changed by the time it lands, unless the reader has moved on', async () => {
  let left = 232;
  const city = await createCityMap({
    container: null, state: {}, camera: { center: [-4.25, 55.85], zoom: 12 }, signal: new AbortController().signal,
    room: () => ({ ...room(), left }), onRegion: vi.fn(), onCamera: vi.fn(),
  });
  const { map } = made;
  const view = { bounds: [[-2.3, 53.4], [-2.2, 53.5]], bearing: 0 };
  const land = (lng) => {
    map.centre = { lng, lat: 55.85 };
    map.emit('moveend');
  };
  city.fly(view);
  land(-4.25);
  expect(map.easeTo).not.toHaveBeenCalled();

  city.fly(view);
  left = 304;
  land(-4.25);
  expect(map.cameraForBounds).toHaveBeenLastCalledWith(view.bounds, { padding: { ...room(), left: 304 }, bearing: 0 });
  expect(map.easeTo).toHaveBeenCalledTimes(1);
  land(-4.25);
  expect(map.easeTo).toHaveBeenCalledTimes(1);

  city.fly(view);
  left = 232;
  land(-4.3);
  expect(map.easeTo).toHaveBeenCalledTimes(1);

  media.matches = true;
  city.fly(view);
  left = 304;
  map.centre = { lng: -4.25, lat: 55.85 };
  vi.advanceTimersByTime(1500);
  expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ duration: 0 }));
});

it('frames a place on the whole map where the pieces over it leave no room', async () => {
  const city = await createCityMap({
    container: null, state: {}, camera: { center: [-4.25, 55.85], zoom: 12 }, signal: new AbortController().signal, room, onRegion: vi.fn(), onCamera: vi.fn(),
  });
  const { map } = made;
  const bounds = [[-2.3, 53.4], [-2.2, 53.5]];
  map.cameraForBounds.mockReturnValueOnce(undefined);
  city.fly({ bounds, bearing: 0, clear: { right: 1400 } });
  expect(map.cameraForBounds).toHaveBeenLastCalledWith(bounds, { bearing: 0 });
  expect(map.flyTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 13 }));
});

it('leans back as the reader zooms in, but leaves a flight its own tilt', async () => {
  const { map, city } = await start();
  const { transformCameraUpdate } = map.options;
  expect(transformCameraUpdate({ zoom: 9, pitch: 60 }).pitch).toBe(0);
  expect(transformCameraUpdate({ zoom: 16, pitch: 60 }).pitch).toBe(TILT);
  city.fly({ center: [-4.2, 55.8], zoom: 17, pitch: 20 });
  expect(transformCameraUpdate({ zoom: 9, pitch: 60 })).toEqual({});
  map.emit('moveend');
  expect(transformCameraUpdate({ zoom: 9, pitch: 60 }).pitch).toBe(0);
});

it('keeps a narrow or zoomed desktop window at full sharpness', async () => {
  media.matches = true;
  media.touch = false;
  vi.stubGlobal('devicePixelRatio', 3);
  const { map } = await start();
  expect(map.options.pixelRatio).toBe(2);
});

it('keeps the map to itself in the wide layout, and follows the layout when it changes', async () => {
  vi.stubGlobal('devicePixelRatio', 3);
  const { map } = await start();
  expect(map.options.cooperativeGestures).toBe(false);
  expect(map.options.pixelRatio).toBe(2);
  media.listeners.forEach((listener) => listener({ matches: true }));
  expect(map.cooperativeGestures.enable).toHaveBeenCalled();
  media.listeners.forEach((listener) => listener({ matches: false }));
  expect(map.cooperativeGestures.disable).toHaveBeenCalled();
});

it('stops listening for the layout when the map is removed', async () => {
  const { city } = await start();
  expect(media.listeners.size).toBe(1);
  city.remove();
  expect(media.listeners.size).toBe(0);
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = () => vi.advanceTimersByTimeAsync(0);

/** A map with the street style still on its way. */
async function startWithStreets() {
  config.MAP_BASEMAP_ENABLED = true;
  const style = deferred();
  vi.mocked(loadBasemap).mockReturnValue(style.promise);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const onSourceError = vi.fn();
  const city = await createCityMap({
    container: null, state: { flooded: ['a'] }, camera: {}, signal: new AbortController().signal, room, onRegion: vi.fn(), onSourceError, onReady: vi.fn(), onContextLost: vi.fn(),
  });
  return { city, map: made.map, style, onSourceError };
}

it('makes the map without waiting for the street style, and adds the streets when it arrives', async () => {
  const { map, style, onSourceError } = await startWithStreets();
  expect(map.sheet).toEqual({ flooded: ['a'] });
  map.emit('style.load');
  style.resolve({ name: 'liberty' });
  await flush();
  expect(map.sheet).toEqual({ flooded: ['a'], terrain: true, streets: 'liberty' });
  expect(map.states.get('a')).toEqual({ flooded: true });
  expect(onSourceError).not.toHaveBeenCalled();
});

it('keeps streets that arrive before the map can take them', async () => {
  const { map, style } = await startWithStreets();
  style.resolve({ name: 'liberty' });
  await flush();
  expect(map.sheet.streets).toBeUndefined();
  map.emit('style.load');
  expect(map.sheet.streets).toBe('liberty');
});

it('costs only the streets when the street style cannot be fetched', async () => {
  const { city, map, style, onSourceError } = await startWithStreets();
  map.emit('style.load');
  style.reject(new Error('Street map style could not load.'));
  await flush();
  expect(onSourceError.mock.calls).toEqual([['openmaptiles']]);
  city.update({ flooded: ['c'] });
  expect(map.sheet).toEqual({ flooded: ['c'], terrain: true });
});

it.each([['before', true], ['after', false]])('drops a street style MapLibre refuses, arriving %s the map is ready', async (_, early) => {
  const { city, map, style, onSourceError } = await startWithStreets();
  if (!early) map.emit('style.load');
  style.resolve({ name: 'faulty' });
  await flush();
  if (early) map.emit('style.load');
  expect(onSourceError.mock.calls).toEqual([['openmaptiles']]);
  city.update({ flooded: ['c'] });
  expect(map.sheet).toEqual({ flooded: ['c'], terrain: true });
  expect(map.states.get('c')).toEqual({ flooded: true });
});

it.each([['before', true], ['after', false]])('rebuilds without the streets when their style breaks the diff, arriving %s the map is ready', async (_, early) => {
  const { city, map, style, onSourceError } = await startWithStreets();
  if (!early) map.emit('style.load');
  style.resolve({ name: 'unbuildable' });
  await flush();
  if (early) map.emit('style.load');
  expect(onSourceError.mock.calls).toEqual([['openmaptiles']]);
  city.update({ flooded: ['c'] });
  map.finishRebuild();
  expect(map.sheet).toEqual({ flooded: ['c'], terrain: true });
  expect(map.states.get('c')).toEqual({ flooded: true });
});

/** What MapLibre reports for the street source, then the map settling. */
async function settle(map, ...events) {
  await flush();
  for (const [type, event] of events) map.emit(type, { sourceId: 'openmaptiles', ...event });
  map.emit('idle');
}

it('does not say the streets loaded on Retry when its tile index or a tile fails', async () => {
  const { city, map, style } = await startWithStreets();
  map.emit('style.load');
  style.reject(new Error('no answer'));
  await flush();
  vi.mocked(loadBasemap).mockResolvedValue({ name: 'liberty' });
  const answer = city.retryStreets();
  await settle(map, ['error', { error: new Error('500') }]);
  await expect(answer).resolves.toBe(false);
});

it('fetches the street style afresh on Retry', async () => {
  const { city, map, style, onSourceError } = await startWithStreets();
  map.emit('style.load');
  style.reject(new Error('no answer'));
  await flush();
  vi.mocked(loadBasemap).mockResolvedValue({ name: 'liberty' });
  let answered = false;
  const answer = city.retryStreets().then((drawn) => { answered = drawn; return drawn; });
  await flush();
  expect(map.sheet.streets).toBe('liberty');
  // The style being applied is not yet the streets being loaded.
  expect(answered).toBe(false);
  await settle(map);
  await expect(answer).resolves.toBe(true);
  // With streets already on the map they are taken off first, so that their tiles are asked for again.
  const setStyle = vi.spyOn(map, 'setStyle');
  const again = city.retryStreets();
  await settle(map);
  await again;
  expect(setStyle.mock.calls.map(([sheet]) => sheet.streets)).toEqual([undefined, 'liberty']);
  expect(onSourceError).toHaveBeenCalledTimes(1);
});

it('is ready once the map is idle, and only once', async () => {
  const { map, onReady } = await start();
  vi.advanceTimersByTime(9_000);
  expect(onReady).not.toHaveBeenCalled();
  map.emit('idle');
  vi.advanceTimersByTime(60_000);
  map.emit('render');
  expect(onReady).toHaveBeenCalledTimes(1);
});

it('is ready without the street tiles when they never answer, but not without our own', async () => {
  const { map, onReady } = await start();
  map.unanswered = new Set(['openmaptiles', 'terrain']);
  vi.advanceTimersByTime(60_000);
  map.emit('render');
  expect(onReady).not.toHaveBeenCalled();
  map.unanswered.delete('terrain');
  map.emit('render');
  // Ready already, before the map has gone idle.
  expect(onReady).toHaveBeenCalledTimes(1);
  map.emit('render');
  map.emit('idle');
  expect(onReady).toHaveBeenCalledTimes(1);
});

it('does not say the streets loaded when MapLibre refuses their style after Retry', async () => {
  const { city, map, style } = await startWithStreets();
  map.emit('style.load');
  style.reject(new Error('no answer'));
  await flush();
  // The context is lost, so the style waits for the map to be able to take it.
  map.lose();
  vi.mocked(loadBasemap).mockResolvedValue({ name: 'faulty' });
  const answer = city.retryStreets();
  await flush();
  map.restore();
  map.emit('idle');
  await expect(answer).resolves.toBe(false);
});

it('gives up the street style request when the map is removed', async () => {
  const { city, style, onSourceError } = await startWithStreets();
  const [[signal]] = vi.mocked(loadBasemap).mock.calls;
  city.remove();
  expect(signal.aborted).toBe(true);
  style.reject(new Error('aborted'));
  await flush();
  expect(onSourceError).not.toHaveBeenCalled();
});

it('picks a small area or a council, and away from Glasgow looks for no block', async () => {
  const { city, map, onPick } = await start();
  const area = { layer: { id: 'uk-area' }, properties: { council: 'E08000035', area: 'E01011264' } };
  const council = { layer: { id: 'uk-council' }, properties: { council: 'E08000035' } };
  blockAt.mockClear();
  city.update({ flooded: [], elsewhere: true, uk: { shown: true } });
  const press = { point: {}, lngLat: { toArray: () => [-1.5, 53.8] } };
  map.hits = [area, council];
  map.emit('click', press);
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'area', properties: { ...area.properties, at: [-1.5, 53.8] }, wardId: null });
  map.hits = [council];
  map.emit('click', press);
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'council', properties: { ...council.properties, at: [-1.5, 53.8] }, wardId: null });
  expect(blockAt).not.toHaveBeenCalled();
});

it('picks a building of the street map away from Glasgow, marks it, and says so where its height is not mapped', async () => {
  const { city, map, onPick } = await start();
  city.update({ flooded: [], elsewhere: true, uk: { shown: true } });
  const part = { type: 'Polygon', coordinates: [] };
  ukBuildingAt.mockReturnValueOnce({ properties: { render_height: 33, render_min_height: 3 }, part });
  map.emit('click', { point: {} });
  expect(onPick).toHaveBeenLastCalledWith({ kind: 'block', properties: { height: 33 }, look: 'look', wardId: null });
  expect(map.sheet.building).toEqual({ part, height: 33, base: 3 });
  ukBuildingAt.mockReturnValueOnce({ properties: { render_height: 5 }, part });
  map.emit('click', { point: {} });
  expect(onPick.mock.lastCall[0].properties).toEqual({ height: null });
  city.setPicked(null);
  expect(map.sheet.building).toBeUndefined();
});

it("colours the street map's buildings that have a level, as their tiles arrive, and stops far out", async () => {
  const { city, map } = await start();
  const square = { type: 'Polygon', coordinates: [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]] };
  const listed = [readBorough({ features: [{ geometry: square, properties: { level: 2 } }] })];
  const coloured = async () => (await answer({ url: map.sheet.levels })).data.features.map(({ properties }) => properties.level);
  city.update({ flooded: [], uk: { listed } });
  vi.advanceTimersByTime(1000);
  expect(await coloured()).toEqual([]);
  map.drawn = [{ geometry: square, properties: { render_height: 20 } }];
  map.emit('data', { sourceId: 'openmaptiles', tile: {} });
  vi.advanceTimersByTime(1000);
  expect(await coloured()).toEqual([2]);
  map.drawn = [];
  map.moving = true;
  map.emit('data', { sourceId: 'openmaptiles', tile: {} });
  vi.advanceTimersByTime(1000);
  expect(await coloured()).toEqual([2]);
  map.moving = false;
  map.zoom = 13;
  map.emit('moveend');
  vi.advanceTimersByTime(1000);
  expect(map.sheet.levels).toBeUndefined();
});

it('tells of the part of the map that a small screen leaves clear, beside its own middle', async () => {
  media.matches = true;
  const { onRegion } = await start();
  const { centre, middle } = onRegion.mock.lastCall[0];
  expect(middle).toEqual([-4.25, 55.86]);
  expect(centre[0]).toBe(-4.25);
  expect(centre[1]).toBeCloseTo(55.86 + (400 - (72 + 800 - 156) / 2) / 1000);
});

it('is about Glasgow until it is well out or its middle is elsewhere, and says so without waiting for it to rest', async () => {
  const { map, onRegion } = await start();
  /** The whole city fits at zoom 13 here. */
  const told = () => onRegion.mock.lastCall[0].inGlasgow;
  const go = (zoom, centre = { lng: -4.25, lat: 55.86 }) => {
    Object.assign(map, { zoom, centre });
    map.emit('move');
    return told();
  };
  expect(onRegion.mock.calls).toEqual([[{ zoom: 16, box: [-5, 55, -4, 56], centre: [-4.25, 55.86], middle: [-4.25, 55.86], inGlasgow: true }]]);
  expect(go(12.4)).toBe(true);
  expect(onRegion).toHaveBeenCalledTimes(1);
  expect(go(12.2)).toBe(false);
  expect(go(12.4)).toBe(false);
  expect(go(12.7)).toBe(true);
  expect(go(16, { lng: -3.19, lat: 55.95 })).toBe(false);
  expect(onRegion).toHaveBeenCalledTimes(4);
  map.emit('moveend');
  expect(onRegion).toHaveBeenCalledTimes(5);
});

it('is about Glasgow while the city stands over what covers the lower part of a phone', async () => {
  const { map, onRegion } = await start();
  const go = (lat, bearing = 0, zoom = 13) => {
    Object.assign(map, { zoom, bearing, centre: { lng: -4.25, lat } });
    map.emit('move');
    return onRegion.mock.lastCall[0].inGlasgow;
  };
  /** The city ends at 55.78127, and 160 pixels are 0.0077 degrees here. */
  expect(go(55.775)).toBe(true);
  expect(go(55.772)).toBe(false);
  expect(go(55.775, 180)).toBe(false);
  expect(go(55.935, 180)).toBe(true);
  expect(go(55.775, 0, 16)).toBe(false);
});

it('goes a little closer than a council needs when its areas would only just be missing', async () => {
  const { city, map } = await start();
  const zoomOf = (zoom) => {
    map.cameraForBounds.mockReturnValueOnce({ center: [0, 0], zoom, bearing: 0 });
    city.fly({ bounds: [[0, 0], [1, 1]], bearing: 0, reach: 9.05 });
    return map.flyTo.mock.lastCall[0].zoom;
  };
  expect([7.5, 8.8, 9.05, 11].map(zoomOf)).toEqual([7.5, 9.05, 9.05, 11]);
  expect(map.flyTo.mock.lastCall[0]).not.toHaveProperty('reach');
});

it('has terrain only near, where the map leans back, and only where there are hills to show', async () => {
  const { map } = await start();
  const go = (zoom, centre = { lng: -4.25, lat: 55.86 }) => {
    Object.assign(map, { zoom, centre });
    map.emit('move');
    return map.sheet.terrain ?? false;
  };
  expect(map.sheet.terrain).toBe(true);
  expect([11.8, 11.6, 11.8, 12].map((zoom) => go(zoom))).toEqual([true, false, false, true]);
  expect(go(16, { lng: -3.19, lat: 55.95 })).toBe(false);
});

it('tells the page where it is now and then on the way, once it is away from Glasgow', async () => {
  const { map, onRegion } = await start();
  map.zoom = 8;
  map.emit('move');
  expect(onRegion).toHaveBeenCalledTimes(2);
  map.emit('move');
  expect(onRegion).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(400);
  map.emit('move');
  expect(onRegion).toHaveBeenCalledTimes(3);
});

it('gives the moving layer every state, and takes it away with the map', async () => {
  const { city } = await start();
  expect(moving.sync).toHaveBeenLastCalledWith(expect.objectContaining({ flooded: ['a'] }));
  city.update({ flooded: ['a'], moving: { hour: 8 } });
  expect(moving.sync).toHaveBeenLastCalledWith(expect.objectContaining({ moving: { hour: 8 } }));
  city.remove();
  expect(moving.remove).toHaveBeenCalled();
});

it('hands the simulated engines every state, follows them when asked, and takes them away with the map', async () => {
  const { city } = await start();
  city.update({ flooded: ['a'], engines: { placing: true } });
  expect(engines.sync).toHaveBeenLastCalledWith(expect.objectContaining({ engines: { placing: true } }));
  city.follow([0, 10]);
  expect(engines.follow).toHaveBeenCalledWith([0, 10]);
  city.remove();
  expect(engines.remove).toHaveBeenCalled();
});
