// Draw the 3D buildings tiles in a real MapLibre map and prove that nothing is missing or doubled.
//
//   node scripts/check-city3d-buildings.mjs [--tiles DIR] [--control DIR] [--shots DIR] [--maplibre-slicing]
//
// DIR holds buildings/{z}/{x}/{y}.pbf and buildings-index.json (default: public/data/city3d).
// For every tile it compares the vertices MapLibre built for the extrusions with what the file
// holds: four per wall plus the roof, so a wall MapLibre skips shows up as a shortfall of four.
// It also checks that no feature id appears in two tiles. --control is a set built with
// `buildings.py --no-nudge`, which must fall short by exactly its clip edges, and --shots
// saves pictures of the walls that go missing there beside the real tiles.
// Past zoom 14 it draws every tile again with the app's map options (src/.../tileOptions.js).
// --maplibre-slicing leaves MapLibre's own default instead, a control that must fail.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { argv, exit } from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { TILE_OPTIONS } from '../src/components/City3D/tileOptions.js';

const here = resolve(fileURLToPath(new URL('.', import.meta.url)));
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at > 0 ? resolve(argv[at + 1]) : fallback;
};
const tilesDir = option('tiles', resolve(here, '../public/data/city3d'));
const controlDir = option('control', null);
const shotsDir = option('shots', null);
const maplibreDir = resolve(here, '../node_modules/maplibre-gl/dist');
const TYPES = { '.mjs': 'text/javascript', '.html': 'text/html', '.pbf': 'application/x-protobuf', '.css': 'text/css' };

const sets = { a: tilesDir, ...(controlDir ? { b: controlDir } : {}) };
const missing = [];

function serve(request, response) {
  const { pathname } = new URL(request.url, 'http://localhost');
  let file = null;
  if (pathname === '/') file = join(here, 'check-city3d-buildings.html');
  else if (pathname.startsWith('/maplibre/')) file = join(maplibreDir, pathname.slice(10));
  else {
    const match = /^\/tiles\/([ab])\/(\d+\/\d+\/\d+\.pbf)$/.exec(pathname);
    if (match && sets[match[1]]) file = join(sets[match[1]], 'buildings', match[2]);
  }
  const inside = file && [here, maplibreDir, ...Object.values(sets)].some((root) => file.startsWith(root + sep));
  if (!inside || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
    if (pathname.startsWith('/tiles/')) missing.push(pathname);
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
}

function nonEmptyTiles(directory, zoom) {
  const root = join(directory, 'buildings', String(zoom));
  return readdirSync(root).flatMap((x) => readdirSync(join(root, x))
    .filter((name) => statSync(join(root, x, name)).size > 0)
    .map((name) => [Number(x), Number(name.replace('.pbf', ''))]));
}

const index = JSON.parse(readFileSync(join(tilesDir, 'buildings-index.json'), 'utf8'));
const server = createServer(serve);
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
let failed = false;
const report = (label, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `: ${detail}` : ''}`);
  failed ||= !ok;
};

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  // A CI runner draws with no graphics card, which can take longer than the usual 30 s.
  page.setDefaultTimeout(120_000);
  page.on('pageerror', (error) => console.error('page error:', error.message));
  page.on('console', (message) => message.type() === 'error' && console.error('console:', message.text()));
  await page.goto(origin);
  await page.waitForFunction(() => window.ready);
  const run = (arguments_) => page.evaluate((a) => window.sweep(a), { bounds: index.bounds, ...arguments_ });

  const zooms = [...index.wide_zooms, ...index.zooms];
  for (const zoom of zooms) {
    const files = nonEmptyTiles(tilesDir, zoom);
    const result = await run({ set: 'a', zoom, tiles: files, });
    console.log(`z${zoom}: ${result.tiles} tiles, ${result.features} buildings, ${result.rings} rings, ${result.walls} wall edges, `
      + `${result.straddlers} cross a tile edge, ${result.expectedVertices} vertices for complete extrusions, ${result.actualVertices} built`);
    report(`z${zoom} every non-empty tile loaded`, result.failedToLoad.length === 0 && result.tiles >= files.length,
      `${files.length} tiles, ${result.failedToLoad.length} not loaded`);
    if (result.mismatched.length) console.log(JSON.stringify(result.mismatched));
    report(`z${zoom} every wall drawn`, result.clipEdges === 0 && result.ringsOutside === 0 && result.mismatched.length === 0
      && result.expectedVertices === result.actualVertices,
      `${result.clipEdges} clip edges, ${result.ringsOutside} rings wholly outside their tile, ${result.mismatched.length} tiles differ`);
    report(`z${zoom} no building in two tiles`, result.duplicateIds === 0, `${result.duplicateIds} repeated ids`);
    report(`z${zoom} no map errors (empty tiles load cleanly)`, result.errors.length === 0, result.errors.slice(0, 2).join('; '));
    assert.equal(result.features, index.tiles[zoom].features);
  }
  // Together the z14 and the wider tiles hold every block once.
  const holding = [14, ...index.wide_zooms];
  assert.equal(holding.reduce((total, zoom) => total + index.tiles[zoom].features, 0), index.counts.buildings);
  const options = argv.includes('--maplibre-slicing') ? {} : TILE_OPTIONS;
  for (const [level, zoom] of holding.flatMap((level) => [15, 18].map((zoom) => [level, zoom]))) {
    const files = nonEmptyTiles(tilesDir, level);
    const { features } = index.tiles[level];
    const result = await page.evaluate((a) => window.overscaled(a), { bounds: index.bounds, level, zoom, tiles: files, options });
    report(`zoom ${zoom} every block of every z${level} tile drawn whole`,
      result.sliced === 0 && result.notWhole.length === 0 && result.mismatched.length === 0 && result.errors.length === 0
        && result.features === features && result.expectedVertices === result.actualVertices,
      `${result.features} of ${features} blocks, ${result.sliced} sliced tiles, ${result.notWhole.length} of `
      + `${files.length} tiles not drawn from the file, ${result.mismatched.length} differ`);
  }
  report('no tile request missed', missing.length === 0, missing.slice(0, 3).join(', '));

  if (controlDir) {
    // Only the wider tiles hold footprints that reach past their tile, so only they can have clip edges.
    const [level] = index.wide_zooms;
    const control = await run({ set: 'b', zoom: level, tiles: nonEmptyTiles(controlDir, level), });
    const short = control.mismatched.reduce((total, tile) => total + (tile.expected - tile.actual), 0);
    console.log(`control z${level} (clip edges left in): ${control.clipEdges} edges at risk in ${control.mismatched.length} tiles, `
      + `${control.expectedVertices - control.actualVertices} vertices short`);
    report('control: MapLibre skips a wall for exactly each clip edge', control.clipEdges > 0 && short === 4 * control.clipEdges,
      `${control.clipEdges} clip edges, ${short} vertices short`);

    if (shotsDir) {
      mkdirSync(shotsDir, { recursive: true });
      let number = 0;
      let differing = 0;
      // The longest walls the control loses, one per tile: the easiest to see.
      const longest = control.samples.sort((p, q) => q.length - p.length)
        .filter((sample, at, all) => all.findIndex((other) => other.x === sample.x && other.y === sample.y) === at);
      for (const sample of longest.slice(0, 4)) {
        const [dx, dy] = [sample.b[0] - sample.a[0], sample.b[1] - sample.a[1]];
        // Look at the wall from outside, against the outward normal (dy, -dx) of its ring; from the
        // other side if it is a courtyard wall that only shows from inside the building.
        const outside = (Math.atan2(-dy, -dx) * 180 / Math.PI + 360) % 360;
        let best = null;
        for (const bearing of [outside, (outside + 180) % 360]) {
          const views = {};
          for (const set of ['a', 'b']) {
            const shown = await page.evaluate((v) => window.show(v), {
              set, level, bounds: index.bounds, lngLat: sample.lonLat, zoom: 19, bearing, pitch: 60,
            });
            assert.equal(shown.errors.length, 0);
            views[set] = await page.screenshot({ clip: { x: 340, y: 150, width: 600, height: 500 } });
          }
          const different = await page.evaluate(([a, b]) => window.differ(a, b),
            [views.a.toString('base64'), views.b.toString('base64')]);
          if (!best || different > best.different) best = { different, views };
        }
        for (const [set, name] of [['a', 'nudged'], ['b', 'control']]) {
          writeFileSync(join(shotsDir, `edge-${number}-${name}.png`), best.views[set]);
        }
        console.log(`picture ${number} (${shotsDir}/edge-${number}-*.png): ${best.different} pixels differ`);
        differing += best.different > 0;
        number++;
      }
      // Some lost walls hide behind their neighbours or face a courtyard, so one clear case is enough.
      report('a wall the control loses is plainly missing in its picture and drawn in the real one', differing > 0,
        `${differing} of ${number} pictures differ`);
    }
  }
} finally {
  await browser.close();
  server.close();
}
exit(failed ? 1 : 0);
