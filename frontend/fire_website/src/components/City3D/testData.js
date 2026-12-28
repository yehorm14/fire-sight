// Fixtures in the shapes of docs/CITY3D.md, for tests only. Never copy them into public/data.
export const wardTextFixture = {
  ward_id: 'S13002976',
  ward_name: 'Anderston/City/Yorkhill',
  streets: { included: true, reason: null, max_distance_m: 50 },
  blocks: { count: 2, estimated: 0, median_height: 14.2, tallest: ['NS56NE_1', 'NS56NE_2'] },
  block_details: {
    NS56NE_1: { height: 32.8, highest: 82.4, street: 'Hope Street', lon: -4.2578, lat: 55.8622 },
    NS56NE_2: { height: 21.5, highest: 25, street: null, lon: -4.2455, lat: 55.8583 },
  },
  floods: { 'river-high': { blocks_touched: 1, blocks: ['NS56NE_2'], streets_touched: 1, streets: ['Broomielaw'] } },
};

export const floodsFixture = {
  attribution: 'Fixture attribution.',
  licence_url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
  likelihood_note: 'Fixture likelihood note.',
  // Coastal has no entry: its statements are "not carried", as in a build made before they were.
  attribution_statements: {
    river: {
      title: 'River Flood Maps', document: 'Fixture river document.pdf', document_date: '2025-02-05', url: '/fixture-river.pdf',
      required: 'Fixture required line.', entries: [{ holder: 'Fixture river holder', pages: [4], text: ['Fixture river words.'] }],
    },
    'surface-water': {
      title: 'Surface Water & Small Watercourses Flood Maps', document: 'Fixture water document.pdf', document_date: '2025-02-05',
      url: '/fixture-water.pdf',
      required: 'Fixture required line.',
      entries: [{ holder: 'Fixture water holder', pages: [7, 8], text: ['Fixture first line.', 'Fixture second line.'] }],
    },
  },
  tiles: '/data/city3d/floods/{likelihood}/{z}/{x}/{y}.pbf',
  minzoom: 9,
  maxzoom: 14,
  bounds: [-4.39242, 55.78127, -4.07171, 55.92964],
  scenarios: [
    {
      id: 'river-high', source: 'river', source_title: 'River flooding', likelihood: 'high',
      likelihood_label: 'High likelihood', definition: 'Fixture definition of high likelihood.',
      tileset: 'high', source_layer: 'river', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: true, required_attribution: 'Fixture required line.', statements_url: '/fixture.pdf',
      zooms: { 10: { covered_percent: 99.8 } },
    },
    {
      id: 'river-medium', source: 'river', source_title: 'River flooding', likelihood: 'medium',
      likelihood_label: 'Medium likelihood', definition: 'Fixture definition of medium likelihood.',
      tileset: 'medium', source_layer: 'river', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: true, required_attribution: 'Fixture required line.', statements_url: '/fixture.pdf',
      zooms: { 10: { covered_percent: 99.8 } },
    },
    {
      id: 'river-low', source: 'river', source_title: 'River flooding', likelihood: 'low',
      likelihood_label: 'Low likelihood', definition: 'Fixture definition of low likelihood.',
      tileset: 'low', source_layer: 'river', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: true, required_attribution: 'Fixture required line.', statements_url: '/fixture.pdf',
      zooms: { 10: { covered_percent: 99.8 } },
    },
    {
      id: 'surface-water-high', source: 'surface-water', source_title: 'Surface water and small watercourses flooding', likelihood: 'high',
      likelihood_label: 'High likelihood', definition: 'Fixture definition of high likelihood.',
      tileset: 'high', source_layer: 'surface-water', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: true, required_attribution: 'Fixture required line.', statements_url: '/fixture.pdf',
      zooms: { 10: { covered_percent: 70.2 } },
    },
    {
      id: 'surface-water-medium', source: 'surface-water', source_title: 'Surface water and small watercourses flooding', likelihood: 'medium',
      likelihood_label: 'Medium likelihood', definition: 'Fixture definition of medium likelihood.',
      tileset: 'medium', source_layer: 'surface-water', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: true, required_attribution: 'Fixture required line.', statements_url: '/fixture.pdf',
      zooms: { 10: { covered_percent: 70.2 } },
    },
    {
      id: 'surface-water-low', source: 'surface-water', source_title: 'Surface water and small watercourses flooding', likelihood: 'low',
      likelihood_label: 'Low likelihood', definition: 'Fixture definition of low likelihood.',
      tileset: 'low', source_layer: 'surface-water', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: true, required_attribution: 'Fixture required line.', statements_url: '/fixture.pdf',
      zooms: { 10: { covered_percent: 70.2 } },
    },
    {
      id: 'coastal-high', source: 'coastal', source_title: 'Coastal flooding', likelihood: 'high',
      likelihood_label: 'High likelihood', definition: 'Fixture definition of high likelihood.',
      tileset: 'high', source_layer: 'coastal', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: false,
      zooms: { 10: { covered_percent: 99.8 } },
    },
    {
      id: 'coastal-medium', source: 'coastal', source_title: 'Coastal flooding', likelihood: 'medium',
      likelihood_label: 'Medium likelihood', definition: 'Fixture definition of medium likelihood.',
      tileset: 'medium', source_layer: 'coastal', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: false,
      zooms: { 10: { covered_percent: 99.8 } },
    },
    {
      id: 'coastal-low', source: 'coastal', source_title: 'Coastal flooding', likelihood: 'low',
      likelihood_label: 'Low likelihood', definition: 'Fixture definition of low likelihood.',
      tileset: 'low', source_layer: 'coastal', version: 'fixture', issue_dates: ['2000-01-01'],
      dataset_statements_carried: false,
      zooms: { 10: { covered_percent: 99.8 } },
    },
  ],
};

/** A street style with one layer of each kind the city style sorts. */
export const basemapFixture = {
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
  sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'background', type: 'background', paint: {} },
    { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park' },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' },
    { id: 'road_minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation' },
    { id: 'highway_name', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', layout: { 'text-field': ['get', 'name'] } },
    {
      id: 'water_name_point_label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'water_name',
      filter: ['match', ['geometry-type'], ['MultiPoint', 'Point'], true, false], layout: { 'text-field': ['get', 'name'] },
    },
    { id: 'label_village', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', layout: { 'text-field': ['get', 'name'] } },
  ],
};
