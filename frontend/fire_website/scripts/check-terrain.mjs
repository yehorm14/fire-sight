// `node scripts/check-terrain.mjs [--shots DIR]`: draw public/data/city3d/terrain.json in MapLibre as
// raster-dem terrain in headless Chrome and check it. Needs `npm ci` first and the terrain files built
// by `uv run data-pipeline/city3d/terrain.py`. Checks, each failing the run with exit code 1:
//   1. the style accepts the TileJSON (encoding, tile size) and turns terrain on;
//   2. every terrain tile request returns 200 (no 404 inside the bounds);
//   3. MapLibre's terrain height matches the 0.5 m LiDAR at 12 fixed ground points;
//   4. no seams: at every internal tile edge of the top zoom, neither the heights at DEM pixel centres
//      nor the drawn hillshade show a step on the edge.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { argv, exit } from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const frontend = fileURLToPath(new URL('../', import.meta.url));
const shots = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/maplibre/maplibre-gl.css">
<style>html,body,#map{margin:0;width:100%;height:100%}</style><div id="map"></div>
<script type="module">
import { Map, setWorkerUrl } from '/maplibre/maplibre-gl.mjs';
setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
const map = window.map = new Map({
  container: 'map', center: [-4.2627, 55.8505], zoom: 10.4, pitch: 0, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true },
  style: { version: 8,
    sources: { dem: { type: 'raster-dem', url: '/data/city3d/terrain.json' } },  // encoding and tileSize come from the TileJSON
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8e8e8' } },
             { id: 'hill', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.8, 'hillshade-shadow-color': '#222' } }] },
});
map.on('load', () => { window.map.setTerrain({ source: 'dem', exaggeration: 1 }); window.ready = true; });
window.go = (lng, lat, zoom, extra = {}) => new Promise((done) => {
  map.once('idle', () => done());
  map.jumpTo({ center: [lng, lat], zoom, ...extra });
});
</script>`;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  const file = path === '/' ? null
    : path.startsWith('/maplibre/') ? join(frontend, 'node_modules/maplibre-gl/dist', normalize(path.slice(10)))
    : join(frontend, 'public', normalize(path));
  if (file !== null && !file.startsWith(frontend)) { response.writeHead(403).end(); return; }
  try {
    const body = file === null ? PAGE : await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/html' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// Ground heights (m above Ordnance Datum Newlyn) from the 0.5 m DTM at random open-ground points.
const POINTS = [
  [-4.414588, 55.892988, 6.08], [-4.383772, 55.933536, 127.01], [-4.348840, 55.857953, 10.64],
  [-4.323707, 55.870021, 6.41], [-4.294361, 55.813208, 31.83], [-4.267860, 55.793361, 60.41],
  [-4.244780, 55.810297, 61.41], [-4.225404, 55.893068, 107.86], [-4.189499, 55.831647, 13.73],
  [-4.150162, 55.817661, 38.00], [-4.111531, 55.886395, 79.31], [-4.048227, 55.859991, 75.39],
];
const POINT_MEDIAN_LIMIT = 0.5;  // metres
const LIMIT_RATIO = 1.5;

// Mean change in screen brightness across the line at the centre of the view (the tile edge), against the
// largest change across the other lines 40 to 200 px either side, over a 200 px band. A real seam is a
// line along the whole band, so it beats any natural line beside it.
async function edgeRatio(page, e) {
  await page.evaluate(([x, y]) => window.go(x, y, 12.5), e.centre);
  return page.evaluate((axis) => {
    const c = window.map.getCanvas(), w = c.width, h = c.height, copy = document.createElement('canvas');
    copy.width = w; copy.height = h;
    const g = copy.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    const grey = (x, y) => px[(y * w + x) * 4];
    const lines = axis === 'x' ? w : h, depth = axis === 'x' ? h : w, mid = lines >> 1;
    const lineChange = (i) => {
      let sum = 0;
      for (let j = depth / 2 - 100; j < depth / 2 + 100; j++) sum += Math.abs(axis === 'x' ? grey(i, j) - grey(i - 1, j) : grey(j, i) - grey(j, i - 1));
      return sum / 200;
    };
    const others = [];
    for (let i = mid - 200; i < mid + 200; i++) if (Math.abs(i - mid) > 40) others.push(lineChange(i));
    return Math.max(lineChange(mid), lineChange(mid + 1)) / Math.max(...others, 0.5);
  }, e.axis);
}

const failures = [];
const check = (ok, message) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`); if (!ok) failures.push(message); };

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const tileStatus = [];
  page.on('response', (r) => { if (r.url().includes('/terrain/')) tileStatus.push(r.status()); });
  page.on('pageerror', (e) => failures.push(`page error ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
  await page.goto(origin);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await page.evaluate(() => window.go(-4.2627, 55.8505, 10.4));

  const info = await page.evaluate(() => {
    const source = window.map.getSource('dem');
    return { type: source.type, encoding: source.encoding, tileSize: source.tileSize, maxzoom: source.maxzoom,
             terrain: window.map.getTerrain(), bounds: source.bounds };
  });
  console.log(JSON.stringify(info));
  check(info.type === 'raster-dem' && info.encoding === 'terrarium' && info.tileSize === 512, 'source is raster-dem, Terrarium, 512 px from the TileJSON');
  check(info.terrain?.source === 'dem', 'map terrain uses the source');
  if (shots) {
    await mkdir(shots, { recursive: true });
    await page.evaluate(() => window.go(-4.2627, 55.8505, 10.4, { pitch: 60, bearing: 25 }));
    await page.evaluate(() => window.map.setTerrain({ source: 'dem', exaggeration: 4 }));
    await page.evaluate(() => window.go(-4.2627, 55.8505, 10.4, { pitch: 60, bearing: 25 }));
    await page.screenshot({ path: join(shots, 'terrain-overview-x4.png') });
    await page.evaluate(() => window.map.setTerrain({ source: 'dem', exaggeration: 1 }));
    await page.evaluate(() => window.go(-4.2627, 55.8505, 10.4, { pitch: 0, bearing: 0 }));
  }

  // 3. Heights against the LiDAR.
  const errors = [];
  for (const [lng, lat, truth] of POINTS) {
    await page.evaluate(([x, y]) => window.go(x, y, 14), [lng, lat]);
    const h = await page.evaluate(([x, y]) => window.map.queryTerrainElevation([x, y]), [lng, lat]);
    errors.push(Math.abs(h - truth));
    console.log(`point ${lng},${lat} lidar ${truth.toFixed(2)} maplibre ${h?.toFixed(2)}`);
  }
  errors.sort((a, b) => a - b);
  const median = errors[Math.floor(errors.length / 2)];
  check(errors.every(Number.isFinite) && median < POINT_MEDIAN_LIMIT, `terrain height vs LiDAR at ${errors.length} points: median ${median.toFixed(2)} m, max ${errors.at(-1).toFixed(2)} m`);

  // 4. Seams at every internal tile edge of the top zoom, two ways.
  const z = info.maxzoom, n = 2 ** z, span = n * 512;
  const [west, south, east, north] = info.bounds;
  const tx = (lng) => Math.round(((lng + 180) / 360) * n);
  const ty = (lat) => Math.round(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const lngAt = (px) => (px / span) * 360 - 180;
  const latAt = (py) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / span))) * 180) / Math.PI;
  const [x0, x1, y0, y1] = [tx(west), tx(east), ty(north), ty(south)];
  const edges = [];
  for (let x = x0 + 1; x < x1; x++) for (const f of [0.3, 0.5, 0.7]) edges.push({ axis: 'x', edge: x * 512, along: latAt((y0 + (y1 - y0) * f) * 512) });
  for (let y = y0 + 1; y < y1; y++) for (const f of [0.3, 0.5, 0.7]) edges.push({ axis: 'y', edge: y * 512, along: lngAt((x0 + (x1 - x0) * f) * 512) });
  const at = (e, p) => (e.axis === 'x' ? [lngAt(p), e.along] : [e.along, latAt(p)]);
  for (const e of edges) e.centre = at(e, e.edge);
  const tyAt = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);

  // (a) Heights at the centres of the six DEM pixels either side of the edge: the step across the edge must
  // not exceed 1.5 times the largest step among the other pixels, plus 0.2 m of quantisation and rounding.
  // (MapLibre holds a height flat within half a pixel of a tile edge when queried, so sub-pixel queries
  // there say nothing about the data; the mesh and hillshade use the neighbouring tile's edge pixels.)
  let worstStep = 0, missing = 0;
  for (const e of edges) {
    await page.evaluate(([x, y]) => window.go(x, y, 14), at(e, e.edge));
    const heights = await page.evaluate((points) => points.map((p) => window.map.queryTerrainElevation(p)), Array.from({ length: 12 }, (_, i) => at(e, e.edge + i - 6 + 0.5)));
    if (heights.some((h) => !Number.isFinite(h))) { missing++; continue; }
    const steps = heights.slice(1).map((h, i) => Math.abs(h - heights[i]));  // steps[5] crosses the edge
    const others = Math.max(...steps.filter((_, i) => i !== 5));
    worstStep = Math.max(worstStep, steps[5] - 1.5 * others - 0.2);
  }
  check(missing === 0, `${edges.length} edge profiles all returned heights (${missing} missing)`);
  check(worstStep <= 0, `pixel step across every tile edge is within the steps beside it (worst margin ${worstStep.toFixed(2)} m)`);

  // (b) The drawn hillshade, at zoom 12.5 with the edge at the centre of the view.
  let worstRatio = 0;
  await page.evaluate(() => window.map.setTerrain(null));
  for (const e of edges) {
    const ratio = await edgeRatio(page, e);
    if (ratio > 0.8) {
      console.log('edge ratio', ratio.toFixed(2), JSON.stringify(e));
      if (shots) await page.screenshot({ path: join(shots, `edge-${e.axis}-${e.edge}.png`) });
    }
    worstRatio = Math.max(worstRatio, ratio);
  }
  check(worstRatio <= LIMIT_RATIO, `hillshade brightness change on a tile edge is at most ${worstRatio.toFixed(2)} of the largest change beside it (limit ${LIMIT_RATIO}), over ${edges.length} edges`);

  // Control: serve the wrong tile on one side of an edge and the same measure must flag it.
  const bad = edges.find((e) => e.axis === 'x');
  const wrong = await readFile(join(frontend, `public/data/city3d/terrain/${z}/${x1 - 1}/${y1 - 1}.png`));
  const control = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await control.route(`**/terrain/${z}/${bad.edge / 512 - 1}/${tyAt(bad.along)}.png`, (route) => route.fulfill({ body: wrong, contentType: 'image/png' }));
  await control.goto(origin);
  await control.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await control.evaluate(() => window.map.setTerrain(null));
  const flagged = await edgeRatio(control, bad);
  check(flagged > LIMIT_RATIO, `control: a wrong tile beside an edge is flagged (ratio ${flagged.toFixed(2)})`);
  await control.close();

  if (shots) {  // Hillshade over the top-zoom tile edges, for the eye.
    await page.evaluate(() => window.map.setTerrain(null));
    await page.evaluate(([x, y]) => window.go(x, y, 11.6, { pitch: 0 }), [lngAt((x0 + (x1 - x0) / 2) * 512), latAt((y0 + (y1 - y0) / 2) * 512)]);
    await page.screenshot({ path: join(shots, 'terrain-hillshade-flat.png') });
  }
  check(tileStatus.length > 0 && tileStatus.every((s) => s === 200), `${tileStatus.length} terrain tile requests, statuses ${[...new Set(tileStatus)].join(',')}`);
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `${failures.length} check(s) failed` : 'terrain check passed');
exit(failures.length ? 1 : 0);
