import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createExpression, featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORECAST_BANDS } from '../../forecastBands';
import { wardFill } from './fires/wardAppearance';
import { BUILDINGS_SOURCE, cityColors, cityStyle, CONTOURS_PATH, loadBasemap, TERRAIN_SOURCE, WIDE_BUILDINGS_SOURCES } from './cityStyle';
import { WHOLE_CITY } from './places';
import { basemapFixture } from './testData';

const DATA = 'public/data/city3d';
const read = (name) => JSON.parse(readFileSync(`${DATA}/${name}`, 'utf8'));
const wards = read('wards.geojson');
const DRAPED = new Set(['background', 'fill', 'line', 'raster', 'hillshade', 'color-relief']);
const state = {
  nightMode: false, wards, year: wards.years.at(-1), wardId: 'S13002976', flood: null, contours: true,
};

describe.each([['with streets', basemapFixture], ['without streets', null]])('the city style %s', (_, basemap) => {
  const { layers, sources } = cityStyle(state, basemap);
  const ids = layers.map(({ id }) => id);

  it('has unique layer ids and nothing draped above the buildings', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(layers.slice(ids.indexOf('buildings') + 1).filter(({ type }) => DRAPED.has(type))).toEqual([]);
  });

  it('draws terrain and building tiles, not the prototype buildings file', () => {
    expect(sources.terrain.type).toBe('raster-dem');
    expect(sources.buildings).toMatchObject({ type: 'vector', promoteId: 'uid' });
    expect(sources.buildings.tiles[0]).toBe(`${window.location.origin}/data/city3d/buildings/{z}/{x}/{y}.pbf`);
    expect(JSON.stringify(sources)).not.toContain('buildings.geojson');
  });

  it('asks for text only when the street style supplies the glyphs', () => {
    expect(layers.some((layer) => layer.layout?.['text-field'])).toBe(Boolean(basemap));
  });
});

it('draws ward fills under water and streets, and ward outlines over them', () => {
  const ids = cityStyle(state, basemapFixture).layers.map(({ id }) => id);
  const order = ['park', 'ward-observed', 'water', 'road_minor', 'ward-line', 'highway_name', 'buildings', 'label_village', 'ward-names'];
  expect(ids.filter((id) => order.includes(id))).toEqual(order);
});

it('changes paint at once, so the ground draped on the terrain never keeps old colours', () => {
  expect(cityStyle(state, basemapFixture).transition).toEqual({ duration: 0, delay: 0 });
  expect(cityStyle({ ...state, nightMode: true }, null).transition).toEqual({ duration: 0, delay: 0 });
});

it('names each loch once: the street map leaves lochs to the open water layer while that is on', () => {
  const water = { hydrants: null, reaches: null, picked: null };
  const names = (viewState) => {
    const style = cityStyle(viewState, basemapFixture);
    expect(validateStyleMin(style).map(({ message }) => message)).toEqual([]);
    const { filter } = style.layers.find(({ id }) => id === 'water_name_point_label');
    return ['lake', 'bay'].filter((kind) => featureFilter(filter, 'layers[0].filter').filter({ zoom: 14 }, { type: 1, properties: { class: kind } }));
  };
  expect(names(state)).toEqual(['lake', 'bay']);
  expect(names({ ...state, water })).toEqual(['bay']);
});

it('matches terrain.json', () => {
  const file = read('terrain.json');
  expect(TERRAIN_SOURCE).toMatchObject({
    tiles: file.tiles, tileSize: file.tileSize, encoding: file.encoding, minzoom: file.minzoom, maxzoom: file.maxzoom,
    bounds: file.bounds,
  });
});

it('draws every building source alike, with only the large blocks of the wide ones below zoom 14', () => {
  const layers = cityStyle(state, null).layers.filter(({ type }) => type === 'fill-extrusion');
  expect(layers.map(({ id, source, minzoom }) => [id, source, minzoom])).toEqual([
    ['buildings', 'buildings', 13], ['buildings-wide', 'buildings-wide', 13], ['buildings-widest', 'buildings-widest', 13],
  ]);
  for (const wide of layers.slice(1)) {
    expect(wide.paint).toEqual(layers[0].paint);
    expect(wide.filter).toEqual(['step', ['zoom'], false, 13, ['get', 'large'], 14, true]);
  }
});

it('stands every block of a coarse tile at its full height one zoom level on, also those without the mark for large ones', () => {
  for (const layer of cityStyle(state, null).layers.filter(({ type }) => type === 'fill-extrusion')) {
    const { value } = createExpression(layer.paint['fill-extrusion-height'], { type: 'number' });
    const height = (zoom) => value.evaluate({ zoom }, { type: 'Polygon', properties: { height: 17 } });
    expect([layer.id, height(13), height(14), height(15)]).toEqual([layer.id, 0, 17, 17]);
  }
});

it('matches the building index', () => {
  const index = read('buildings-index.json');
  expect([BUILDINGS_SOURCE.minzoom, BUILDINGS_SOURCE.maxzoom]).toEqual(index.zooms);
  expect(Object.values(WIDE_BUILDINGS_SOURCES).map(({ minzoom, maxzoom }) => [minzoom, maxzoom]))
    .toEqual(index.wide_zooms.map((zoom) => [zoom, zoom]));
  expect(BUILDINGS_SOURCE.bounds).toEqual(index.bounds);
  expect(WHOLE_CITY.bounds.flat()).toEqual(index.bounds);
  expect(Object.values(index.counts.wards).reduce((total, count) => total + count, 0)).toBe(61470);
  expect(Object.keys(index.counts.wards).sort()).toEqual(wards.features.map(({ properties }) => properties.ward_id).sort());
});

it('keeps the committed city data within 30 MB, with no file over 1 MB', () => {
  const sizes = readdirSync(DATA, { recursive: true }).map((name) => statSync(join(DATA, name)))
    .filter((info) => info.isFile()).map((info) => info.size);
  expect(sizes.reduce((total, size) => total + size, 0)).toBeLessThanOrEqual(30_000_000);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(1_000_000);
});

describe.each([['with streets', basemapFixture], ['without streets', null]])('the relief %s', (_, basemap) => {
  const layerIds = (night) => cityStyle({ ...state, nightMode: night }, basemap).layers.map(({ id }) => id);

  it('is a hillshade from the terrain source, so no tile is downloaded twice, over the ward colours and under water, streets and buildings', () => {
    const style = cityStyle(state, basemap);
    const relief = style.layers.find(({ id }) => id === 'relief');
    expect(relief).toMatchObject({ type: 'hillshade', source: 'terrain' });
    expect(Object.values(style.sources).filter(({ type }) => type === 'raster-dem')).toHaveLength(1);
    const ids = layerIds(false);
    expect(ids.indexOf('ward-observed')).toBeLessThan(ids.indexOf('relief'));
    expect(ids.indexOf('relief')).toBeLessThan(ids.indexOf('buildings'));
    if (basemap) expect(ids.indexOf('relief')).toBeLessThan(ids.indexOf('road_minor'));
  });

  it('leaves the ground itself at exaggeration 1 and is lit from the map, not the screen', () => {
    const style = cityStyle({ ...state, hills: true }, basemap);
    expect(style.terrain).toEqual({ source: 'terrain', exaggeration: 1 });
    expect(style.layers.find(({ id }) => id === 'relief').paint).toMatchObject({
      'hillshade-illumination-anchor': 'map', 'hillshade-illumination-direction': 315,
    });
  });

  it('fades out by street level, where it would only slow drawing', () => {
    const relief = cityStyle(state, basemap).layers.find(({ id }) => id === 'relief');
    expect(relief.maxzoom).toBe(15);
    expect(relief.paint['hillshade-exaggeration']).toEqual(['interpolate', ['linear'], ['zoom'], 13.5, 0.85, 15, 0]);
  });

  it('has its own colours in Night mode, so that shade shows on the dark ground', () => {
    const paint = (night) => cityStyle({ ...state, nightMode: night }, basemap).layers.find(({ id }) => id === 'relief').paint;
    expect(paint(true)['hillshade-shadow-color']).not.toBe(paint(false)['hillshade-shadow-color']);
    expect(paint(true)['hillshade-highlight-color']).not.toBe(paint(false)['hillshade-highlight-color']);
  });
});

describe('the height lines', () => {
  const file = read(CONTOURS_PATH.split('/').at(-1));

  it('are drawn over the shading and under water, streets and buildings', () => {
    const ids = cityStyle(state, basemapFixture).layers.map(({ id }) => id);
    const order = ['ward-observed', 'relief', 'contours', 'contours-bold', 'water', 'road_minor', 'contour-heights', 'buildings'];
    expect(ids.filter((id) => order.includes(id))).toEqual(order);
  });

  it('are in the file every 10 m, and no other height', () => {
    const heights = file.features.map(({ properties }) => properties.height);
    expect(heights).toEqual(heights.map((_, at) => heights[0] + at * 10));
    expect(heights[0] % 10).toBe(0);
  });

  it('split into thin and bold by the same rule, so that each height is in one layer, as the key says', () => {
    const { layers, sources } = cityStyle(state, basemapFixture);
    expect(sources.contours).toEqual({ type: 'geojson', data: window.location.origin + CONTOURS_PATH });
    const filter = (id) => layers.find((layer) => layer.id === id).filter;
    expect(filter('contours-bold')).toEqual(['==', ['%', ['get', 'height'], 50], 0]);
    expect(filter('contours')).toEqual(['!', filter('contours-bold')]);
    expect(filter('contour-heights')).toEqual(filter('contours-bold'));
  });

  it('are not asked for before the map has been about Glasgow', () => {
    const { layers, sources } = cityStyle({ ...state, contours: false }, basemapFixture);
    expect(sources.contours).toBeUndefined();
    expect(layers.filter(({ source }) => source === 'contours')).toEqual([]);
  });

  it('carry no height without the street style, which supplies the letters', () => {
    expect(cityStyle(state, null).layers.some(({ id }) => id === 'contour-heights')).toBe(false);
  });
});

// WCAG contrast of two colours; the ground is the night ground with a ward fill over it.
const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const luminance = (color) => color.map((v) => v / 255)
  .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((total, v, i) => total + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

// MapLibre builds no tiles for a hidden layer, so showing one after a change of year left the wards bare for a moment.
it('keeps both ward fills built and shows the one for the kind of year', () => {
  for (const year of [wards.years[0], wards.years.at(-1)]) {
    const { layers } = cityStyle({ ...state, year, hills: true }, null);
    const [observed, forecast] = ['ward-observed', 'ward-forecast'].map((id) => layers.find((layer) => layer.id === id));
    const [shown, unshown] = year.forecast ? [forecast, observed] : [observed, forecast];
    for (const layer of [observed, forecast]) {
      expect(layer.layout?.visibility).toBeUndefined();
      expect(layer.paint['fill-opacity-transition']).toMatchObject({ duration: 0 });
    }
    expect(shown.paint['fill-opacity'].at(-1)).toBeGreaterThan(0);
    expect(unshown.paint['fill-opacity']).toBe(0);
  }
});

it('keeps night blocks apart from the ground under every fires colour', () => {
  const layers = cityStyle({ ...state, year: wards.years[0], nightMode: true }, null).layers;
  const ground = rgb(cityColors(true).ground);
  // The fill opacity at building zoom.
  const opacity = layers.find(({ id }) => id === 'ward-observed').paint['fill-opacity'].at(-1);
  for (const band of FORECAST_BANDS.filter(({ min }) => min !== undefined)) {
    const fill = rgb(wardFill(band, true));
    const under = ground.map((v, i) => v + (fill[i] - v) * opacity);
    // A dwelling-fire count of zero is the lightest fill, which no ward has had in a recorded year.
    const least = band.id === 'zero' ? 2.5 : 3;
    for (const name of ['low', 'tall', 'flooded', 'picked']) {
      expect(contrast(rgb(cityColors(true)[name]), under), `${name} on ${band.id}`).toBeGreaterThan(least);
    }
  }
});

describe('the third-party street style', () => {
  const answer = (body, headers = {}) => vi.fn(async () => new Response(
    typeof body === 'string' ? body : JSON.stringify(body), { headers: { 'content-type': 'application/json', ...headers } },
  ));
  afterEach(() => vi.unstubAllGlobals());

  it('is taken when it has the shape the map needs', async () => {
    vi.stubGlobal('fetch', answer(basemapFixture));
    await expect(loadBasemap()).resolves.toEqual(basemapFixture);
  });

  it.each([
    ['empty', {}],
    ['null', null],
    ['not JSON', '<html>'],
    ['without layers', { ...basemapFixture, layers: undefined }],
    ['without its street source', { ...basemapFixture, sources: {} }],
    ['without glyphs', { ...basemapFixture, glyphs: undefined }],
    ['given a street source with no type', { ...basemapFixture, sources: { openmaptiles: {} } }],
    ['given a street source that is a list', { ...basemapFixture, sources: { openmaptiles: [] } }],
    ['given a street source with no address', { ...basemapFixture, sources: { openmaptiles: { type: 'vector' } } }],
    ['given street tiles that are not addresses', { ...basemapFixture, sources: { openmaptiles: { type: 'vector', tiles: [1] } } }],
    ['given a street source of another type', { ...basemapFixture, sources: { openmaptiles: { type: 'raster', url: 'https://a.test' } } }],
  ])('is refused when it is %s', async (_, body) => {
    vi.stubGlobal('fetch', answer(body));
    await expect(loadBasemap()).rejects.toThrow();
  });

  it('is refused when it is oversized', async () => {
    vi.stubGlobal('fetch', answer({ ...basemapFixture, padding: 'x'.repeat(2_000_001) }));
    await expect(loadBasemap()).rejects.toThrow();
  });

  // Answers only when `deliver` is called, and is refused if it has been aborted by then.
  const held = () => {
    let deliver;
    vi.stubGlobal('fetch', vi.fn((_, { signal }) => new Promise((done, fail) => {
      signal.addEventListener('abort', () => fail(new Error('aborted')));
      deliver = () => done(new Response(JSON.stringify(basemapFixture)));
    })));
    return () => deliver();
  };

  it('is read when it came while the page stood still for longer than the time limit', async () => {
    vi.useFakeTimers();
    const deliver = held();
    const loaded = expect(loadBasemap()).resolves.toEqual(basemapFixture);
    // After one long frame of the 3D map, only the timer already waiting runs before the answer is read.
    vi.advanceTimersToNextTimer();
    deliver();
    await loaded;
    vi.useRealTimers();
  });

  it('is given up on after 10 seconds with no answer, leaving no timer behind', async () => {
    vi.useFakeTimers();
    held();
    let failed = false;
    const refused = expect(loadBasemap().finally(() => { failed = true; })).rejects.toThrow('aborted');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(failed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await refused;
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('gives only its background and the layers of its street source', () => {
    const extra = [
      { id: 'elsewhere', type: 'line', source: 'other', 'source-layer': 'transportation' },
      { id: 'sourceless', type: 'fill' },
      { type: 'line', source: 'openmaptiles' },
      null,
    ];
    const ids = (basemap) => cityStyle(state, basemap).layers.map(({ id }) => id);
    expect(ids({ ...basemapFixture, layers: [...basemapFixture.layers, ...extra] })).toEqual(ids(basemapFixture));
  });
});

it('pales the colours on the ground while something moves on it, from where the first cars show, and only then', () => {
  const uk = { shown: true, measure: 'homes', councils: 'uk-risk://councils/1', areas: 'uk-risk://areas/1', bare: [], council: null, area: null };
  const opacity = (id, viewState, zoom) => createExpression(cityStyle({ ...state, ...viewState }, null).layers.find((layer) => layer.id === id).paint['fill-opacity'], { type: 'number' }).value.evaluate({ zoom });
  for (const [id, viewState] of [['ward-observed', { year: wards.years[0] }], ['ward-forecast', { year: wards.years.at(-1) }], ['uk-area', { uk, elsewhere: true }]]) {
    for (const moving of [{ cars: [{}], people: null }, { cars: null, people: [{}] }]) {
      expect(opacity(id, { ...viewState, moving }, 13), id).toBeLessThanOrEqual(0.45);
      expect(opacity(id, { ...viewState, moving }, 9.4), id).toBe(opacity(id, viewState, 9.4));
    }
    for (const moving of [null, { cars: [], people: null }]) expect(opacity(id, { ...viewState, moving }, 13), id).toBeGreaterThan(0.8);
  }
});

describe('away from Glasgow', () => {
  const uk = { shown: true, measure: 'homes', councils: 'uk-risk://councils/1', areas: 'uk-risk://areas/1', bare: ['E08000035'], council: 'E08000035', area: 'E01011264' };
  const elsewhere = { ...state, uk, elsewhere: true };

  it.each([['with streets', basemapFixture], ['without streets', null]])('is a style MapLibre accepts, %s', (_, basemap) => {
    for (const nightMode of [false, true]) {
      for (const areas of [null, uk.areas]) {
        const style = cityStyle({ ...elsewhere, nightMode, uk: { ...uk, areas, area: null } }, basemap);
        expect(validateStyleMin(style).map(({ message }) => message)).toEqual([]);
      }
    }
  });

  it("draws the UK's areas and OpenStreetMap's buildings instead of Glasgow's wards and blocks", () => {
    const ids = cityStyle(elsewhere, basemapFixture).layers.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(['uk-council', 'uk-area', 'uk-buildings']));
    expect(ids).not.toContain('buildings');
    expect(cityStyle(elsewhere, null).layers.map(({ id }) => id)).not.toContain('uk-buildings');
  });

  it("draws London's listed buildings over the street map's, and pales the ground under them", () => {
    const layers = (levels) => cityStyle({ ...elsewhere, levels }, basemapFixture).layers;
    const ids = layers('uk-risk://levels/1').map(({ id }) => id);
    expect(ids.indexOf('uk-levels')).toBeGreaterThan(ids.indexOf('uk-buildings'));
    expect(layers(null).map(({ id }) => id)).not.toContain('uk-levels');
    const ground = (levels) => layers(levels).find(({ id }) => id === 'uk-area').paint['fill-opacity'].at(-1);
    expect(ground('uk-risk://levels/1')).toBeLessThan(ground(null));
  });

  it('keeps wards and areas both in the style, one of them unseen, so that each can fade into the other', () => {
    const opacity = (viewState, id) => cityStyle(viewState, null).layers.find((layer) => layer.id === id).paint['fill-opacity'];
    const glasgow = { ...elsewhere, elsewhere: false, uk: { ...uk, shown: false } };
    const councils = ['uk-area', 'uk-council', 'uk-council-near'];
    const ward = state.year.forecast ? 'ward-forecast' : 'ward-observed';
    for (const id of councils) expect(opacity(elsewhere, id)).toBeInstanceOf(Array);
    expect(opacity(elsewhere, ward)).toBe(0);
    for (const id of councils) expect(opacity(glasgow, id)).toBe(0);
    expect(opacity(glasgow, ward)).toBeInstanceOf(Array);
  });

  it('fades only where the ground is not draped on the hills, which MapLibre would leave half changed', () => {
    const time = (hills) => cityStyle({ ...elsewhere, hills }, null).layers.find(({ id }) => id === 'uk-area').paint['fill-opacity-transition'].duration;
    expect(time(false)).toBeGreaterThan(0);
    expect(time(true)).toBe(0);
  });

  it('draws the roads fainter from high up, and only away from Glasgow', () => {
    const road = (viewState) => cityStyle(viewState, basemapFixture).layers.find(({ id }) => id === 'road_minor').paint;
    expect(road(elsewhere)['line-opacity']).toBeInstanceOf(Array);
    expect(road(state)).not.toHaveProperty('line-opacity');
  });

  it("keeps Glasgow's own blocks when its small areas are shown", () => {
    const ids = cityStyle({ ...elsewhere, elsewhere: false }, basemapFixture).layers.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(['uk-area', 'buildings']));
    expect(ids).not.toContain('uk-buildings');
  });
});

it('puts a pin over everything else where a card is about a point', () => {
  const { layers, sources } = cityStyle({ ...state, place: [-1.55, 53.8] }, basemapFixture);
  expect(sources.place.data).toEqual({ type: 'Point', coordinates: [-1.55, 53.8] });
  expect(layers.at(-1)).toMatchObject({ id: 'place', source: 'place' });
  expect(cityStyle(state, basemapFixture).sources.place).toBeUndefined();
});
