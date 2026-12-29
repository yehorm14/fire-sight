const picture = (service, layer, size) => `${service}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857`
  + `&bbox={bbox-epsg-3857}&width=${size}&height=${size}&format=image/png&transparent=true`;

/**
 * The planning flood zones of England and Wales, as pictures from the two agencies' own open map services: all of both
 * nations is far too much to keep here, and this way it is never out of date. Each service's own two blues are close
 * enough for one key: dark for zone 3, pale for zone 2.
 */
export const ZONES = {
  england: {
    minzoom: 10, bounds: [-6.42, 49.86, 1.78, 55.82],
    tiles: picture('https://environment.data.gov.uk/spatialdata/flood-map-for-planning-flood-zones/wms', 'Flood_Zones_2_3_Rivers_and_Sea', 512),
    words: 'Flood defences are left out',
    credit: '© Environment Agency copyright and/or database right 2025.',
    colors: ['#394386', '#9bcffb'],
  },
  /** Its service draws nothing at smaller scales. The larger picture shows the zones one zoom earlier. */
  wales: {
    minzoom: 12, bounds: [-5.41, 51.34, -2.64, 53.45],
    tiles: picture('https://datamap.gov.wales/geoserver/ows', 'inspire-nrw:NRW_FLOODZONE_RIVERS_SEAS_MERGED', 1024),
    words: 'Climate change is allowed for',
    credit: 'Contains Natural Resources Wales information © Natural Resources Wales and database right.',
    colors: ['#143c99', '#bdd8fc'],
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
    near: zones !== null && region.zoom >= zones.minzoom,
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
