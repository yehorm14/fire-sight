const picture = (service, layer, size) => `${service}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857`
  + `&bbox={bbox-epsg-3857}&width=${size}&height=${size}&format=image/png&transparent=true`;

const [DARK, PALE] = ['#394386', '#9bcffb'];
const partsOf = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

/** One of SEPA's own layers in a colour of ours. */
const sepaLayer = (id, color) => ({
  id, source: { type: 'mapLayer', mapLayerId: id },
  drawingInfo: { renderer: { type: 'simple', symbol: { type: 'esriSFS', style: 'esriSFSSolid', color: [...partsOf(color), 255] } } },
});
/** Rivers and the sea at medium likelihood over the same at low likelihood. At 48 dots to the inch the service draws one zoom earlier. */
const SEPA_LAYERS = [sepaLayer(1, DARK), sepaLayer(7, DARK), sepaLayer(2, PALE), sepaLayer(8, PALE)];
const sepaPicture = 'https://map.sepa.org.uk/server/rest/services/Open/Flood_Maps/MapServer/export?f=image&format=png8&transparent=true'
  + `&bboxSR=3857&imageSR=3857&size=512,512&dpi=48&bbox={bbox-epsg-3857}&dynamicLayers=${encodeURIComponent(JSON.stringify(SEPA_LAYERS))}`;

const PLANNING = [['Flood zone 3:', '1 in 100 a year or more'], ['Zone 2:', 'down to 1 in 1,000']];
const PLANNING_ABOUT = 'The chance of a flood from a river. From the sea, zone 3 starts at 1 in 200 a year.';

/**
 * The planning flood zones of England and Wales and SEPA's flood map of Scotland, as pictures from the agencies' own open map
 * services: all of a nation is far too much to keep here, and this way it is never out of date. The blues of England and Wales are
 * their own, and close enough for one key: dark for the likelier flood, `steps[0]`, and pale for the other.
 */
export const ZONES = {
  england: {
    minzoom: 10, bounds: [-6.42, 49.86, 1.78, 55.82],
    tiles: picture('https://environment.data.gov.uk/spatialdata/flood-map-for-planning-flood-zones/wms', 'Flood_Zones_2_3_Rivers_and_Sea', 512),
    steps: PLANNING, about: PLANNING_ABOUT, words: 'Flood defences are left out',
    credit: '© Environment Agency copyright and/or database right 2025.',
    colors: [DARK, PALE],
  },
  /** Its service draws nothing at smaller scales. The larger picture shows the zones one zoom earlier. */
  wales: {
    minzoom: 12, bounds: [-5.41, 51.34, -2.64, 53.45],
    tiles: picture('https://datamap.gov.wales/geoserver/ows', 'inspire-nrw:NRW_FLOODZONE_RIVERS_SEAS_MERGED', 1024),
    steps: PLANNING, about: PLANNING_ABOUT, words: 'Climate change is allowed for',
    credit: 'Contains Natural Resources Wales information © Natural Resources Wales and database right.',
    colors: ['#143c99', '#bdd8fc'],
  },
  scotland: {
    minzoom: 11, bounds: [-8.7, 54.6, -0.7, 60.9],
    tiles: sepaPicture,
    steps: [['Medium likelihood:', '1 in 200 a year'], ['Low:', '1 in 1,000']],
    about: 'The chance of a flood from a river or the sea.', words: 'Floods from heavy rain are left out',
    credit: '© SEPA 2025.',
    colors: [DARK, PALE],
  },
};
/** Any thinner, and the dark reds under it turn the blue of the key into purple. */
const OPACITY = 0.85;
const sourceId = (nation) => `flood-zones-${nation}`;

/** `?zones=1`. `nation` is the one of the council in the middle of the map. Glasgow has SEPA's flood map in its place. */
export function useZones({ entry, update, region, nation }) {
  const on = entry.zones === '1';
  const zones = ZONES[nation] ?? null;
  return {
    on,
    drawn: on && !region.inGlasgow,
    nation,
    zones,
    near: region.zoom >= (zones ?? ZONES.england).minzoom,
    setOn: (shown) => update({ zones: shown ? '1' : null }),
  };
}

/** `state.zones` is true while they are drawn. */
export const zonesLayer = {
  id: 'flood-zones',
  sources: ({ zones }) => (zones ? Object.fromEntries(Object.entries(ZONES).map(([nation, { tiles, minzoom, bounds }]) => [
    sourceId(nation), { type: 'raster', tiles: [tiles], tileSize: 512, minzoom, maxzoom: 16, bounds },
  ])) : {}),
  layers: ({ zones }) => (zones ? {
    overStreets: Object.entries(ZONES).map(([nation, { minzoom }]) => (
      { id: sourceId(nation), type: 'raster', source: sourceId(nation), minzoom, paint: { 'raster-opacity': OPACITY, 'raster-fade-duration': 0 } }
    )),
  } : {}),
  pickable: {},
};
