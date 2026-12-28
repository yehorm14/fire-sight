// Blue, which stays apart from the red ward colours in every common kind of colour blindness.
export const extentColor = (nightMode) => (nightMode ? '#5aa9ff' : '#1864c7');
export const EXTENT_OPACITY = 0.75;

/**
 * SEPA's flood extent over the streets. `state.flood` is useFlood's mapState or null. Only the
 * chosen source and likelihood are drawn, so extents never stack into a darker shade.
 */
export const floodLayer = {
  id: 'flood',
  sources: ({ flood }) => (flood ? {
    [flood.sourceId]: {
      type: 'vector',
      // Tiles are fetched in MapLibre's worker, so their address is made absolute.
      tiles: [window.location.origin + flood.tiles],
      minzoom: flood.minzoom,
      maxzoom: flood.maxzoom,
      bounds: flood.bounds,
    },
  } : {}),
  layers: ({ flood, nightMode }) => (flood ? {
    overStreets: [{
      id: 'flood-extent', type: 'fill', source: flood.sourceId, 'source-layer': flood.sourceLayer,
      // Without antialiasing no seam shows where tiles meet.
      paint: { 'fill-color': extentColor(nightMode), 'fill-opacity': EXTENT_OPACITY, 'fill-antialias': false },
    }],
  } : {}),
  flaggedBlocks: ({ flood }) => flood?.blocks ?? [],
  pickable: {},
};
