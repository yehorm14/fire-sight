// `npm run build && npm run check:city3d [-- --shots DIR] [--part 1..4]`: serve dist/ with the Vercel header
// policy and check the 3D view in headless Chromium (software WebGL). OpenFreeMap and the council
// traffic feed are stubbed, so the run is repeatable and needs no network.
// --part runs one of four groups of checks, of about equal length, so that CI can run them side by
// side. Without it, all of them run.
import { mkdirSync, readFileSync } from 'node:fs';
import { argv, env, exit } from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createVercelConfig } from '../csp-config.mjs';
import { recordAnnouncements } from './record-announcements.mjs';
import { createDistServer } from './serve-dist.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const shots = argv.includes('--shots') ? resolve(argv[argv.indexOf('--shots') + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });
const PARTS = [1, 2, 3, 4];
const part = argv.includes('--part') ? Number(argv[argv.indexOf('--part') + 1]) : null;
if (part !== null && !PARTS.includes(part)) throw new Error(`--part takes one of ${PARTS.join(', ')}`);
const inPart = (number) => part === null || part === number;
const readData = (name) => JSON.parse(readFileSync(join(root, 'data/city3d', name), 'utf8'));
const index = readData('buildings-index.json');
const wards = readData('wards.geojson');

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const BUDGET = 3_000_000;
const INVESTIGATE = 1_600_000;
const MAP_CHUNKS = /\/assets\/(cityMap|maplibre-gl)/;
const VIEW_CHUNKS = /\/assets\/(CityView|cityMap)/;
// How long to wait for something that must happen. A CI runner draws with no graphics card, and one frame of
// a wide view with terrain can take longer than Playwright's usual 30 s, which clicks and screenshots wait on.
const SLOW_MS = 120_000;

const STREETS = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { openmaptiles: { type: 'vector', tiles: ['https://tiles.openfreemap.org/stub/{z}/{x}/{y}.pbf'], maxzoom: 14 } },
  layers: [
    { id: 'background', type: 'background' },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' },
  ],
};

const failures = [];
const report = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) failures.push(label);
};

const server = createDistServer({ root, config: createVercelConfig(env, { allowLoopbackHttp: true }) });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** A fresh browser context that records what the page requests and complains about. */
async function open(path, { viewport = DESKTOP, block, style, noWebGL = false, ready = true, hasTouch = false, init } = {}) {
  const context = await browser.newContext({ viewport, hasTouch, colorScheme: 'light' });
  context.setDefaultTimeout(SLOW_MS);
  const seen = { requests: [], bytes: [], bad: [], errors: [] };
  await context.addInitScript((disableWebGL) => {
    window.cityCheck = true;
    document.addEventListener('securitypolicyviolation', (event) => console.error(`CSP ${event.violatedDirective} ${event.blockedURI}`));
    if (disableWebGL) {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
        return type === 'webgl2' ? null : original.call(this, type, ...rest);
      };
    }
  }, noWebGL);
  if (init) await context.addInitScript(init);
  const stub = (route) => {
    const url = route.request().url();
    const headers = { 'access-control-allow-origin': '*' };
    if (url.includes('/styles/')) return route.fulfill({ json: STREETS, headers });
    if (url.startsWith('https://tiles.openfreemap.org/')) return route.fulfill({ body: '', contentType: 'application/x-protobuf', headers });
    if (url.endsWith('/sites')) return route.fulfill({ json: [{ siteId: 'A', from: { description: 'Test street', long: '-4.25', lat: '55.86' } }], headers });
    return route.fulfill({ json: [{ groupKey: 'A', time: '2026-01-01T12:00:00', measurements: { flow: [{ value: 9 }] } }], headers });
  };
  await context.route(/^https:\/\/(tiles\.openfreemap\.org|api\.glasgow\.gov\.uk)\//, stub);
  if (block) await context.route(block, (route) => route.abort());
  if (style) await context.route(/\/styles\//, style);
  const page = await context.newPage();
  page.on('request', (request) => seen.requests.push(request.url()));
  page.on('pageerror', (error) => seen.errors.push(`page error ${error.message}`));
  page.on('console', (message) => {
    // A failed request is reported by the response checks instead.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) seen.errors.push(message.text());
  });
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith('/data/city3d/')) return;
    if (response.status() !== 200) seen.bad.push(`${response.status()} ${pathname}`);
    if (response.status() === 200) seen.bytes.push(response.body().then((body) => body.length, () => 0));
  });
  await page.goto(origin + path);
  if (ready) await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
  return { page, context, seen };
}

const idle = (page) => page.evaluate(() => new Promise((done) => {
  const map = window.cityMap;
  map.once('idle', done);
  map.triggerRepaint();
}));
const settle = async (page) => {
  await page.waitForTimeout(400);
  await idle(page);
  // Idle can come with drawing still queued, which a screenshot would then wait for, against its time limit.
  // Reading one pixel waits for it here, where there is none. The run as a whole is no shorter for it.
  await page.evaluate(() => {
    const gl = window.cityMap.getCanvas().getContext('webgl2');
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  });
};
/** Waits for a camera move that has just been asked for to start and to end. */
const arrive = async (page) => {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => !window.cityMap.isMoving(), undefined, { timeout: 60_000 });
};
const announced = (page) => page.evaluate(() => window.cityAnnounced.at(-1));
const figure = (page) => page.getByTestId('ward-figure').textContent();
const slider = (page) => page.getByRole('slider', { name: 'Financial year' });
/** Clicks around the middle of the map until a block is picked, and returns its uid. */
async function pickBlock(page) {
  const box = await page.locator('.city-map canvas').boundingBox();
  for (const [dx, dy] of [[0.5, 0.6], [0.45, 0.55], [0.55, 0.65], [0.5, 0.75], [0.35, 0.6], [0.65, 0.5]]) {
    await page.mouse.click(box.x + box.width * dx, box.y + box.height * dy);
    const card = page.locator('.city-pick');
    if (await card.count()) return (await card.textContent()).match(/Footprint (\S+)\./)[1];
  }
  return null;
}
const blockState = (page, uid) => page.evaluate((id) => window.cityMap.getFeatureState({ source: 'buildings', sourceLayer: 'buildings', id }), uid);
/** Share of pixels that differ visibly between two PNGs of the same size. */
const changed = (page, first, second) => page.evaluate(async (images) => {
  const [a, b] = await Promise.all(images.map(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  }));
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    if ([0, 1, 2].some((channel) => Math.abs(a[i + channel] - b[i + channel]) > 24)) count += 1;
  }
  return count / (a.length / 4);
}, [first, second].map((png) => png.toString('base64')));
/** Resolves once the map has heard of the loss: a context cannot be restored before that. */
const loseContext = (page) => page.evaluate(() => new Promise((done) => {
  window.cityMap.once('webglcontextlost', () => done());
  window.cityLoser = window.cityMap.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context');
  window.cityLoser.loseContext();
}));
const restoreContext = async (page) => {
  await page.evaluate(() => new Promise((done) => {
    window.cityMap.once('webglcontextrestored', done);
    window.cityLoser.restoreContext();
  }));
  await page.waitForFunction(() => window.cityMap.isStyleLoaded(), undefined, { timeout: 60_000 });
  await settle(page);
};
const quiet = [];
/**
 * Run before the page's own scripts: keeps back every 2 s timer, the steps of the app's 10 s limit on the
 * street style among them, so that the test can tell what waits for it from what is only slow. Every 10 s
 * timer too: one calls the map ready without the streets, and would hide a view that waited for them.
 */
const holdStyleLimit = () => {
  const [set, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)];
  window.held = new Map();
  let id = -1;
  window.setTimeout = (run, delay, ...rest) => {
    if (delay !== 2_000 && delay !== 10_000) return set(run, delay, ...rest);
    window.held.set(id, run);
    return id--;
  };
  window.clearTimeout = (timer) => {
    window.held.delete(timer);
    clear(timer);
  };
};
/** Lets the held timers run, and those that they start in turn, and says how many there were. */
const releaseHeld = (page) => page.evaluate(() => {
  let released = 0;
  // The limit has five steps. The bound stops a timer that always starts another.
  for (let round = 0; round < 10 && window.held.size; round += 1) {
    const waiting = [...window.held.values()];
    window.held.clear();
    for (const run of waiting) run();
    released += waiting.length;
  }
  return released;
});
/** Chooses a place: a button on a wide screen, in the Fly to menu on a small one. */
const fly = async (page, place) => {
  const menu = page.getByText('Fly to a place');
  if (await menu.count()) await menu.click();
  await page.getByRole('button', { name: place }).click();
};

/** The focused element: where its ring is, and whether anything clips it or the page has been scrolled away from the header. */
const focusRing = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const box = el.getBoundingClientRect();
  // 3px outline and 2px offset; the map canvas, map buttons and table buttons draw theirs inside.
  const reach = el.matches('canvas, .maplibregl-ctrl-group button, .city-fires-table button') ? 0 : 5;
  const clippedBy = [];
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipsX = style.overflowX !== 'visible';
    const clipsY = style.overflowY !== 'visible';
    if (!clipsX && !clipsY) continue;
    const edge = parent.getBoundingClientRect();
    const px = (value) => parseFloat(value) || 0;
    const left = edge.left + px(style.borderLeftWidth);
    const right = edge.right - px(style.borderRightWidth);
    const top = edge.top + px(style.borderTopWidth);
    const bottom = edge.bottom - px(style.borderBottomWidth);
    if (clipsX && (box.left - reach < left - 0.5 || box.right + reach > right + 0.5)) clippedBy.push(`${parent.className || parent.tagName} sideways`);
    if (clipsY && parent !== document.documentElement && parent !== document.body
        && (box.top - reach < top - 0.5 || box.bottom + reach > bottom + 0.5)) clippedBy.push(`${parent.className || parent.tagName} vertically`);
  }
  const outline = getComputedStyle(el);
  const drawn = outline.outlineStyle !== 'none' && parseFloat(outline.outlineWidth) >= 2;
  const name = (el.getAttribute('aria-label') || el.innerText || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  // A frame that cannot scroll can still be scrolled by a focus inside it, which hides its own top.
  const moved = [...document.querySelectorAll('.city-view, .city-main')].some((frame) => frame.scrollTop > 0 && getComputedStyle(frame).overflow === 'hidden');
  return { name, drawn: drawn || el.matches('input[type="radio"], input[type="checkbox"], input[type="range"]'), clippedBy, moved,
    onScreen: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth };
});
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth,
  document.querySelector('.city-main').scrollWidth - document.querySelector('.city-main').clientWidth));
/** Waits for two frames, so that input sent next acts on where the page is scrolled to now, not where it was. */
const frames = (page) => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
/** A simulated finger that goes down at (x, y) and travels up to the top edge. */
const swipeUp = (client, x, y) => client.send('Input.synthesizeScrollGesture', { x, y, yDistance: -(y - 10), speed: 4000, gestureSourceType: 'touch' });
/** The same travel sent as separate touch events: a second finger, where the gesture above scrolls nothing. */
async function dragUp(client, x, y) {
  const touch = (type, at) => client.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
  await touch('touchStart', y);
  for (let step = 1; step <= 8; step += 1) {
    await pause(20);
    await touch('touchMove', Math.round(y - ((y - 10) * step) / 8));
  }
  // Held still before lifting, so that no fling carries the page on for an uncertain distance.
  await pause(100);
  await touch('touchMove', 10);
  await touch('touchEnd');
}
/** The first simulated finger that scrolls a bare, tall page on this machine, or null where neither does. */
async function workingFinger(context, x, y) {
  for (const swipe of [swipeUp, dragUp]) {
    const bare = await context.newPage();
    await bare.setContent('<div style="height: 400vh"></div>');
    await frames(bare);
    const client = await context.newCDPSession(bare);
    let scrolls = false;
    for (let attempt = 0; attempt < 3 && !scrolls; attempt += 1) {
      await swipe(client, x, y);
      scrolls = await bare.waitForFunction(() => scrollY > 0, undefined, { timeout: 5_000, polling: 100 }).then(() => true, () => false);
    }
    await bare.close();
    if (scrolls) return swipe;
  }
  return null;
}
/**
 * What on the page would keep one finger on the map from scrolling it, or '' for nothing: CSS that takes
 * vertical panning away, or a listener that cancels the drag. It needs no simulated finger.
 */
const heldBy = (page) => page.evaluate(() => {
  const canvas = document.querySelector('.city-map canvas');
  const faults = [];
  for (let element = canvas; element; element = element.parentElement) {
    const action = getComputedStyle(element).touchAction;
    if (!/^(auto|manipulation)$|pan-y/.test(action)) faults.push(`touch-action ${action} on ${element.className || element.tagName}`);
  }
  const box = canvas.getBoundingClientRect();
  const send = (type, y) => {
    const touch = new Touch({ identifier: 1, target: canvas, clientX: box.x + box.width / 2, clientY: y });
    const down = type === 'touchend' ? [] : [touch];
    return canvas.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: down, targetTouches: down, changedTouches: [touch] }));
  };
  const from = box.y + box.height / 2;
  const kept = [send('touchstart', from), ...[20, 60, 120].map((up) => send('touchmove', from - up))];
  send('touchend', from - 120);
  if (kept.includes(false)) faults.push('a drag is cancelled');
  return faults.join(', ');
});
/** Scrolls down from the middle of the map with a real wheel, or a finger, until the end of the credits is on screen. */
async function reachCredits(page, swipe) {
  // Every scroll position back to the top, whichever box holds it.
  await page.evaluate(() => [document.documentElement, document.body, document.querySelector('.city-main')].forEach((box) => { box.scrollTop = 0; }));
  await frames(page);
  const box = await page.locator('.city-map canvas').boundingBox();
  const { height } = page.viewportSize();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round((Math.max(box.y, 0) + Math.min(box.y + box.height, height)) / 2);
  const client = swipe ? await page.context().newCDPSession(page) : null;
  await page.mouse.move(x, y);
  const left = () => page.evaluate(() => Math.round(document.querySelector('.city-credits').getBoundingClientRect().bottom - innerHeight));
  let still = 0;
  let below = await left();
  while (below > 0 && still < 5) {
    // From the map the finger can only travel up to the top edge.
    if (swipe) await swipe(client, x, y);
    else await page.mouse.wheel(0, 600);
    // A slow machine can take seconds to show a scroll. A page that is held never does.
    await page.waitForFunction((was) => Math.round(document.querySelector('.city-credits').getBoundingClientRect().bottom - innerHeight) < was,
      below, { timeout: 2_000, polling: 100 }).catch(() => {});
    const now = await left();
    still = now < below ? 0 : still + 1;
    below = now;
  }
  await client?.detach();
  return below;
}
const moved = (page) => page.evaluate(() => window.cityMap.getCenter().toArray().map((value) => value.toFixed(3)).join());

try {
  // 1, 2, 4: download budget, no missing files, no CSP or page errors.
  if (inPart(1)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/?view=3d', { viewport });
    const bytes = (await Promise.all(seen.bytes)).reduce((total, length) => total + length, 0);
    report(bytes < BUDGET, `${size} data until ready is under ${BUDGET} bytes`, `${bytes} bytes${bytes > INVESTIGATE ? ' (over 1.6 MB, investigate)' : ''}`);
    await fly(page, 'Whole city');
    await arrive(page);
    await settle(page);
    await page.goto(`${origin}/?view=3d&at=55.8606,-4.2508,11.2,50,0`);
    await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    report(seen.bad.length === 0, `${size} no missing city files at the opening, whole city and zoom 11.2 cameras`, seen.bad.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 3: no WebGL2.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?view=3d&ward=S13002975', { noWebGL: true, ready: false });
    await page.getByRole('heading', { name: '3D is not available in this browser' }).waitFor();
    await slider(page).fill('0');
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002967');
    report((await figure(page)).includes('2009/10'), 'without WebGL2 the ward select and slider work');
    report(await page.getByRole('link', { name: /ward map$/ }).last().getAttribute('href') === '/?view=map&ward=S13002967', 'the fallback links to the current ward');
    const heavy = seen.requests.filter((url) => MAP_CHUNKS.test(url) || /\.(pbf|png)$/.test(new URL(url).pathname) && url.includes('/data/'));
    report(heavy.length === 0, 'without WebGL2 no MapLibre chunk or tile is requested', heavy.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 5, 6, 7: every ward, a picked block through changes, forecast stripes.
  if (inPart(2)) {
    const { page, context, seen } = await open('/?view=3d');
    const wrong = [];
    for (const { properties: { ward_id: id }, geometry } of wards.features) {
      await page.getByLabel('Ward', { exact: true }).selectOption(id);
      const shown = (await page.getByTestId('block-count').textContent()).match(/^[\d,]+/)[0].replaceAll(',', '');
      // Somewhere on the ward's outline towards its middle, until buildings of that ward are drawn.
      const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates.map(([outer]) => outer).sort((a, b) => b.length - a.length)[0];
      const middle = [0, 1].map((axis) => ring.reduce((total, point) => total + point[axis], 0) / ring.length);
      let drawn = 0;
      for (const point of [middle, ...[0, 0.25, 0.5, 0.75].map((at) => ring[Math.floor(at * ring.length)].map((value, axis) => (value + middle[axis]) / 2))]) {
        await page.evaluate((center) => window.cityMap.jumpTo({ center, zoom: 14, pitch: 0, bearing: 0 }), point);
        await idle(page);
        drawn = await page.evaluate((ward) => window.cityMap.queryRenderedFeatures({ layers: window.cityMap.getStyle().layers.filter((layer) => layer.type === 'fill-extrusion').map((layer) => layer.id) })
          .filter((feature) => feature.properties.ward_id === ward).length, id);
        if (drawn) break;
      }
      if (!drawn || Number(shown) !== index.counts.wards[id]) wrong.push(`${id} drawn ${drawn}, shown ${shown}`);
    }
    report(wards.features.length === 23 && wrong.length === 0, 'buildings are drawn in all 23 wards and the counts match the index', wrong.join('; '));

    await fly(page, 'George Square');
    await arrive(page);
    await settle(page);
    const uid = await pickBlock(page);
    await settle(page);
    const before = seen.requests.filter((url) => url.includes('/buildings/'));
    await slider(page).fill('18');
    await page.getByLabel('Night mode').check();
    await settle(page);
    const again = seen.requests.filter((url) => url.includes('/buildings/')).slice(before.length).filter((url) => before.includes(url));
    report(again.length === 0, 'loaded building tiles are not fetched again', `${again.length} repeats`);
    // A chosen ward is framed, which may well ask for tiles again.
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002975');
    await arrive(page);
    await settle(page);
    const state = uid && await blockState(page, uid);
    report(Boolean(state?.picked), 'the picked block survives year, Night mode and ward changes', uid ?? 'no block picked');

    await page.evaluate(() => window.cityMap.jumpTo({ center: [-4.255, 55.858], zoom: 11.6, pitch: 0, bearing: 0 }));
    for (const night of [true, false]) {
      await page.getByLabel('Night mode').setChecked(night);
      await settle(page);
      const stripes = await page.evaluate(() => ({
        images: window.cityMap.listImages().filter((id) => id.startsWith('stripe-')).length,
        drawn: window.cityMap.queryRenderedFeatures({ layers: ['ward-forecast'] }).length,
      }));
      report(stripes.images > 0 && stripes.drawn > 0, `forecast stripes drawn after a style diff (${night ? 'Night' : 'day'})`, `${stripes.images} images`);
      if (shots) await page.screenshot({ path: join(shots, `check-stripes-${night ? 'night' : 'day'}.png`) });
    }
    report(seen.bad.length === 0, 'no missing city files while moving around the city', seen.bad.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 7b: a block whose own tile is out of view is still drawn, on its own ground, when its overhanging end is on screen.
  if (inPart(1)) for (const [viewport, zooms] of [[DESKTOP, [13, 14, 15, 16, 17, 18]], [PHONE, [16, 17, 18]]]) {
    const { page, context, seen } = await open('/?view=3d&at=55.87659,-4.22122,17,0,90', { viewport });
    const gone = [];
    for (const [uid, center] of [['NS66NW_8442', [-4.22122, 55.87659]], ['NS56NE_4747', [-4.31206, 55.8745]], ['NS56NE_4801', [-4.28776, 55.87455]]]) {
      const mark = (picked) => page.evaluate(([id, value]) => window.cityMap.setFeatureState({ source: 'buildings-wide', sourceLayer: 'buildings', id }, { picked: value }), [uid, picked]);
      for (const zoom of zooms) {
        await page.evaluate((view) => window.cityMap.jumpTo({ pitch: 0, bearing: 90, ...view }), { center, zoom });
        await settle(page);
        const plain = await page.locator('.city-map canvas').screenshot();
        // A feature state changes nothing but the next frame, so no time is given to loading.
        await mark(true);
        await idle(page);
        const marked = await page.locator('.city-map canvas').screenshot();
        await mark(false);
        const { copies, large, ground } = await page.evaluate((id) => {
          const found = window.cityMap.querySourceFeatures('buildings-wide', { sourceLayer: 'buildings', filter: ['==', ['get', 'uid'], id] });
          const tiles = window.cityMap.style.tileManagers['buildings-wide'];
          return { copies: found.length, large: found[0]?.properties.large,
            // The terrain tile under each building tile: a coarser one puts the blocks at the wrong height.
            ground: tiles.getIds().every((key) => window.cityMap.terrain.tileManager.getSourceTile(tiles.getTileByID(key).tileID, true)?.tileID.canonical.z === 12) };
        }, uid);
        // Below zoom 14 only large blocks are drawn.
        const drawn = (zoom < 14 && !large) || await changed(page, plain, marked) > 0;
        // Further out MapLibre itself takes coarser ground for the far tiles.
        if (copies !== 1 || !drawn || (zoom >= 16 && !ground)) gone.push(`${uid} at zoom ${zoom}: ${copies} copies, ${drawn ? 'drawn' : 'not drawn'}, ground ${ground ? 'right' : 'coarse'}`);
      }
    }
    report(gone.length === 0, `${viewport.width}x${viewport.height} blocks that overhang their tile are drawn once in close views of the overhanging end`, gone.join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 8: a short WebGL context loss leaves the ground, the picked block and the controls as they were.
  if (inPart(4)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/?view=3d', { viewport });
    await settle(page);
    const uid = await pickBlock(page);
    // Zoomed out, the picture is nearly all draped ground, which is what a bad restore corrupts.
    const ground = async () => {
      await page.evaluate(() => window.cityMap.jumpTo({ center: [-4.255, 55.858], zoom: 11.6, pitch: 0, bearing: 0 }));
      await settle(page);
      await page.waitForTimeout(1000);
      return page.locator('.city-map canvas').screenshot();
    };
    const intact = await ground();
    await loseContext(page);
    await page.waitForTimeout(300);
    await restoreContext(page);
    const restored = await ground();
    const share = await changed(page, intact, restored);
    report(share < 0.02, `${size} the ground is drawn as before after a context loss`, `${(share * 100).toFixed(1)}% of pixels differ`);
    report(Boolean(uid && (await blockState(page, uid)).picked), `${size} the picked block is still marked after a context loss`, uid ?? 'no block picked');
    if (shots) await page.screenshot({ path: join(shots, `check-context-${size}.png`) });

    await loseContext(page);
    await slider(page).fill('0');
    await page.getByLabel('Night mode').check();
    await restoreContext(page);
    const ready = await page.locator('.city-map').getAttribute('data-map-state');
    report(ready === 'ready' && (await figure(page)).includes('2009/10') && Boolean(uid && (await blockState(page, uid)).picked),
      `${size} the year and Night mode can change while the context is lost`, ready);
    quiet.push(...seen.errors);
    await context.close();
  }

  // 9: one blocked layer leaves the rest working, with a named notice.
  if (inPart(4)) for (const [layer, block, notice] of [
    ['streets', /tiles\.openfreemap\.org/, 'Streets and names could not load.'],
    ['terrain', /\/data\/city3d\/terrain\//, 'Terrain could not load'],
    ['buildings', /\/data\/city3d\/buildings\//, 'Some 3D buildings could not load.'],
    // The wide tiles are sources of their own, and each must be named when it alone fails.
    ...[11, 12].map((z) => [`z${z} buildings`, new RegExp(`/data/city3d/buildings/${z}/`), 'Some 3D buildings could not load.']),
    ['traffic', /api\.glasgow\.gov\.uk/, 'The council traffic feed is not available'],
  ]) {
    const { page, context } = await open(layer === 'traffic' ? '/?view=3d&traffic=1' : '/?view=3d', { block, ready: false });
    const shown = await page.getByText(notice).waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await slider(page).fill('0');
    report(shown && (await figure(page)).includes('2009/10'), `with ${layer} blocked the slider works and a notice names it`);
    await context.close();
  }

  // 9a: a street style that is slow, missing, oversized, malformed or partly invalid costs only the
  // streets. Our own layers never wait for it, a notice names the loss, and Retry brings the streets back.
  if (inPart(2)) {
    const headers = { 'access-control-allow-origin': '*' };
    const json = (body) => (route) => route.fulfill({ json: body, headers });
    const withLayer = (layer) => json({ ...STREETS, layers: [...STREETS.layers, layer] });
    const cases = [
      ['left unanswered', () => {}],
      ['missing', (route) => route.fulfill({ status: 404, headers })],
      ['oversized', json({ ...STREETS, padding: 'x'.repeat(2_100_000) })],
      ['not JSON', (route) => route.fulfill({ body: '<html>', headers })],
      ['an empty object', json({})],
      ['given an invalid paint value', withLayer({ id: 'bad', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': 'wide' } })],
      ['given an invalid filter', withLayer({ id: 'bad', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', filter: ['nonsense'] })],
      ['with a street source that has no type', json({ ...STREETS, sources: { openmaptiles: {} } })],
      ['with a street source that is a list', json({ ...STREETS, sources: { openmaptiles: [] } })],
      ['given a layer named like one of ours', withLayer({ id: 'buildings', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' })],
    ];
    const drawn = (page) => page.evaluate(() => ({
      streets: Boolean(window.cityMap.getSource('openmaptiles')),
      blocks: window.cityMap.queryRenderedFeatures({ layers: ['buildings'] }).length,
      wards: window.cityMap.queryRenderedFeatures({ layers: ['ward-observed'] }).length,
    }));
    for (const [what, style] of cases) {
      // An unanswered style is never given up on until the test says so: a view that waited for it would
      // never be ready, however quick the machine.
      const unanswered = what === 'left unanswered';
      const before = Date.now();
      const { page, context, seen } = await open('/?view=3d', { style, ready: false, init: unanswered ? holdStyleLimit : undefined });
      const ready = await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 }).then(() => true, () => false);
      const waited = Date.now() - before;
      // None held would mean that the app's limit no longer has 2 s steps, and that this case proves nothing.
      const held = unanswered ? await releaseHeld(page) : 0;
      const retry = page.getByRole('button', { name: 'Retry streets' });
      const told = await retry.waitFor().then(() => true, () => false);
      await settle(page);
      const without = await drawn(page);
      await context.unroute(/\/styles\//, style);
      if (told) await retry.click();
      await page.waitForFunction(() => window.cityMap.getSource('openmaptiles')).catch(() => {});
      await settle(page);
      const after = await drawn(page);
      const gone = !(await page.getByText('Streets and names could not load.').count());
      report(ready && (!unanswered || held > 0) && told && !without.streets && without.blocks > 0 && without.wards > 0
        && after.streets && after.blocks > 0 && gone,
      `a street style ${what} costs only the streets, and Retry brings them`,
      `ready ${ready} in ${waited} ms, ${unanswered ? `${held} limit(s) held until then, ` : ''}${without.blocks} blocks without streets, notice ${told}, streets after Retry ${after.streets}`);
      quiet.push(...seen.errors.filter((text) => text.startsWith('CSP') || text.startsWith('page error')));
      await context.close();
    }
    // Retry says that the streets loaded only if their tiles did.
    const indexed = json({ ...STREETS, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } } });
    for (const [what, style, broken, status] of [
      ['every street tile answering 500', json(STREETS), /\/stub\//, 500],
      ['the street tile index answering 404', indexed, /\/planet$/, 404],
      ['the street tiles answering', json(STREETS)],
    ]) {
      const { page, context } = await open('/?view=3d', { style: (route) => route.fulfill({ status: 503, headers }) });
      const retry = page.getByRole('button', { name: 'Retry streets' });
      await retry.waitFor({ timeout: 60_000 });
      await context.unroute(/\/styles\//);
      await context.route(/\/styles\//, style);
      if (broken) await context.route(broken, (route) => route.fulfill({ status, headers }));
      await page.evaluate(() => {
        window.spoken = '';
        new MutationObserver(() => {
          window.spoken += [...document.querySelectorAll('[aria-live], [role="status"]')].map((node) => node.textContent).join(' ');
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      await retry.click();
      await page.waitForFunction(() => window.cityMap.getSource('openmaptiles')).catch(() => {});
      await settle(page);
      // Retry is answered by the notice or the message: wait for the one that is due, then for a wrong one.
      await (broken ? page.getByText('Streets and names could not load.').waitFor()
        : page.waitForFunction(() => window.spoken.includes('Streets and names loaded.'))).catch(() => {});
      await page.waitForTimeout(1_000);
      const said = await page.evaluate(() => window.spoken.includes('Streets and names loaded.'));
      const noticed = Boolean(await page.getByText('Streets and names could not load.').count());
      report(said === !broken && noticed === Boolean(broken),
        `with ${what}, Retry reports what happened`, `said loaded ${said}, notice ${noticed}`);
      await context.close();
    }
    // A layer on a source of the style's own is left out, and the streets are kept.
    const { page, context } = await open('/?view=3d', { style: withLayer({ id: 'extra', type: 'line', source: 'other' }) });
    await settle(page);
    const kept = await drawn(page);
    report(kept.streets && kept.blocks > 0 && !(await page.getByText('Streets and names could not load.').count()),
      'a street layer on another source is left out and the streets stay');
    await context.close();

    // Street tiles, or their index, that never answer: the view is ready all the same and says what it shows.
    for (const [what, body, silent] of [['street tiles that never answer', STREETS, /\/stub\//], ['a street tile index that never answers', { ...STREETS, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } } }, /\/planet$/]]) {
      const waiting = await open('/?view=3d&ward=S13002975', { style: json(body), ready: false });
      await waiting.context.route(silent, () => {});
      // The message clears after a few seconds, so it is recorded from before the view is ready.
      await waiting.page.waitForSelector('[role="status"][aria-atomic="true"]', { state: 'attached' });
      await waiting.page.evaluate(recordAnnouncements);
      const ready = await waiting.page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 60_000 }).then(() => true, () => false);
      const said = await waiting.page.waitForFunction(() => window.cityAnnounced.includes('Showing Calton on the map.')).then(() => true, () => false);
      const asked = waiting.seen.requests.some((url) => silent.test(url));
      report(ready && said && asked, `with ${what} the view is ready and announces its ward`, `ready ${ready}, said ${said}, asked ${asked}`);
      await waiting.context.close();
    }

    // The streets coming, going and coming back, and a lost context, leave a block that overhangs its tile
    // drawn and picked where its own tile is out of view.
    for (const [what, style] of [['arriving', json(STREETS)], ['missing', (route) => route.fulfill({ status: 404, headers })], ['refused', cases.at(-1)[1]]]) {
      const view = await open('/?view=3d&at=55.87659,-4.22122,17,0,90', { style });
      const canvas = view.page.locator('.city-map canvas');
      const picks = async () => {
        await settle(view.page);
        const plain = await canvas.screenshot();
        const spot = await canvas.boundingBox();
        await view.page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
        const card = view.page.locator('.city-pick');
        const uid = await card.count() ? (await card.textContent()).match(/Footprint (\S+)\./)[1] : null;
        await settle(view.page);
        const drawn = await changed(view.page, plain, await canvas.screenshot()) > 0;
        if (uid) await card.getByRole('button').click();
        return uid === 'NS66NW_8442' && drawn;
      };
      const results = [await picks()];
      if (what !== 'arriving') {
        await view.context.unroute(/\/styles\//, style);
        await view.page.getByRole('button', { name: 'Retry streets' }).click();
        await view.page.waitForFunction(() => window.cityMap.getSource('openmaptiles'));
        results.push(await picks());
      }
      await loseContext(view.page);
      await view.page.waitForTimeout(300);
      await restoreContext(view.page);
      results.push(await picks());
      report(results.every(Boolean), `with the street style ${what}, an overhanging block stays drawn and picked through Retry and a context loss`, results.join(', '));
      await view.context.close();
    }
  }

  // 9b: with streets, terrain and buildings all failing, every notice can be read in full.
  if (inPart(4)) for (const [width, height] of [[1366, 650], [1280, 720], [961, 600]]) {
    const { page, context } = await open('/?view=3d&flood=river-medium', { viewport: { width, height }, block: /tiles\.openfreemap\.org|\/data\/city3d\/(terrain|buildings)\//, ready: false });
    const notices = page.locator('.city-notes > p');
    await page.waitForFunction(() => document.querySelectorAll('.city-notes > p').length === 3, undefined, { timeout: 60_000 }).catch(() => {});
    const heights = await notices.evaluateAll((items) => items.map((item) => {
      const box = item.getBoundingClientRect();
      const holder = document.querySelector('.city-panels').getBoundingClientRect();
      return item.scrollHeight <= item.clientHeight + 1 && box.top >= holder.top && box.bottom <= holder.bottom + 0.5;
    }));
    report(heights.length === 3 && heights.every(Boolean), `${width}x${height} all three failure notices can be read in full`, `${heights.filter(Boolean).length} of ${heights.length} whole`);
    await context.close();
  }

  // 10: the ward table at 400% zoom (320x256) and on a small phone: tabbing shows each ward's
  // whole row, not hidden under the header or cut off at the side.
  if (inPart(4)) for (const viewport of [{ width: 320, height: 256 }, { width: 320, height: 568 }]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/?view=3d', { viewport });
    await page.getByText('Table of all 23 wards').click();
    await page.getByText('Table of all 23 wards').focus();
    const hidden = [];
    for (let row = 0; row < wards.features.length; row += 1) {
      await page.keyboard.press('Tab');
      const result = await page.evaluate(() => {
        const button = document.activeElement;
        const cells = [button, ...button.closest('tr')?.querySelectorAll('td') ?? []];
        // A point is seen when the element drawn there is the cell or something inside it.
        const seen = (cell) => {
          const box = cell.getBoundingClientRect();
          return [[box.left + 5, box.top + 5], [box.right - 2, box.top + 5], [box.left + 5, box.bottom - 5], [box.right - 2, box.bottom - 5]]
            .every(([x, y]) => cell.contains(document.elementFromPoint(x, y)));
        };
        return { name: button.textContent, ok: cells.length === 3 && cells.every(seen) };
      });
      if (!result.ok) hidden.push(result.name);
    }
    report(hidden.length === 0, `${size} every focused row of the ward table is wholly visible`, hidden.slice(0, 3).join(', '));
    if (shots) await page.screenshot({ path: join(shots, `check-table-${size}.png`) });
    quiet.push(...seen.errors);
    await context.close();
  }

  // 11: a flood link draws one SEPA extent, marks the listed blocks and clears them again.
  if (inPart(4)) {
    const ward = 'S13002976';
    const listed = readData(`wards/${ward}.json`).floods['river-medium'].blocks;
    const { page, context, seen } = await open(`/?view=3d&ward=${ward}&flood=river-medium&at=55.8575,-4.2650,14.5,0,0`);
    await page.waitForFunction((id) => window.cityMap.getFeatureState({ source: 'buildings', sourceLayer: 'buildings', id }).flooded, listed[0]);
    await settle(page);
    const drawn = () => page.evaluate(() => (window.cityMap.getLayer('flood-extent')
      ? window.cityMap.queryRenderedFeatures({ layers: ['flood-extent'] }).length : 0));
    report(await drawn() > 0, 'a flood link draws the extent and marks the listed blocks');
    if (shots) await page.screenshot({ path: join(shots, 'check-flood.png') });
    await page.getByRole('radio', { name: 'Off' }).check();
    await settle(page);
    report(await drawn() === 0 && !(await blockState(page, listed[0])).flooded, 'switching floods off removes the extent and the marks');
    report(seen.bad.length === 0, 'no missing flood files', seen.bad.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 12: a shared flood link is keyed on the first screen, and Night mode switched while the view is
  // open repaints the draped ground: the map looks as a fresh load in that mode does.
  if (inPart(4)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/?view=3d&ward=S13002971&flood=coastal-low&at=55.8640,-4.3200,13.5,0,0', { viewport });
    const key = page.getByRole('group', { name: 'Flood map key' });
    const box = await key.boundingBox();
    const legend = await page.locator('.city-fires-legend').boundingBox();
    report((await key.textContent()).includes("SEPA's map shows: Coastal flooding, low likelihood")
      && legend.y + legend.height <= box.y && box.y + box.height <= viewport.height,
    `${size} the flood key is on the first screen, clear of the fires legend`);
    const picture = async () => {
      await settle(page);
      await page.waitForTimeout(1000);
      return page.locator('.city-map canvas').screenshot();
    };
    let shown = await picture();
    for (const night of [true, false]) {
      await page.getByLabel('Night mode').setChecked(night);
      const toggled = await picture();
      if (shots) await page.screenshot({ path: join(shots, `check-flood-${night ? 'night' : 'day'}-${size}.png`) });
      await page.reload();
      await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
      shown = await picture();
      const share = await changed(page, toggled, shown);
      report(share < 0.02, `${size} switching to ${night ? 'Night' : 'day'} looks like a fresh load`, `${(share * 100).toFixed(1)}% of pixels differ`);
    }
    quiet.push(...seen.errors);
    await context.close();
  }

  // 13: with floods on, at short and small sizes, the fires legend can be read in full, and an opened
  // block card is shown in full and covers neither the flood key nor the ward's controls.
  if (inPart(3)) for (const [width, height] of [[1366, 650], [1366, 633], [1280, 650], [1280, 720], [1536, 730], [961, 600], [1024, 600], [1100, 700], [375, 667], [360, 640], [350, 550], [320, 568]]) {
    const faults = [];
    const { page, context, seen } = await open('/?view=3d&ward=S13002976&at=55.8606,-4.2600,15,50,-24', { viewport: { width, height } });
    const layout = () => page.evaluate(() => {
      const main = document.querySelector('.city-main');
      main.scrollTop = 0;
      const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
      const overlap = (a, b) => Boolean(a && b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const legend = document.querySelector('.city-fires-legend');
      const covered = [...legend.querySelectorAll('strong, li')].some((part) => [...part.getClientRects()].some((line) => [line.left + 2, line.right - 2]
        .some((x) => !legend.contains(document.elementFromPoint(x, (line.top + line.bottom) / 2)))));
      const [key, card] = [box('.city-flood-key'), box('.city-pick')];
      // On a wide screen the card was once squeezed: all of it must show inside whatever holds it.
      const pick = document.querySelector('.city-pick');
      const holder = document.querySelector('.city-panels').getBoundingClientRect();
      return {
        covered,
        cut: Boolean(pick) && innerWidth > 960 && (pick.scrollHeight > pick.clientHeight + 1 || card.top < holder.top || card.bottom > holder.bottom + 0.5),
        keyBottom: key?.bottom,
        keyOnMap: overlap(key, box('.city-stage')),
        cardTop: card?.top,
        cardOver: ['.city-fires-ward select', '[data-testid="ward-figure"]', '.city-flood-key p'].filter((selector) => overlap(card, box(selector))),
      };
    });
    await settle(page);
    const plain = await pickBlock(page) && await layout();
    if (!plain) faults.push('no block picked with floods off');
    for (const flood of ['surface-water-medium', 'river-medium', 'coastal-low']) {
      await page.goto(`${origin}/?view=3d&ward=S13002976&flood=${flood}&at=55.8606,-4.2600,15,50,-24`);
      await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
      await page.getByText('Purple blocks:').waitFor();
      await settle(page);
      const { covered, keyBottom, keyOnMap } = await layout();
      if (covered) faults.push(`${flood} fires legend covered`);
      if (keyOnMap || !(keyBottom <= height)) faults.push(`${flood} key on the map or below the first screen (${keyBottom})`);
      if (!await pickBlock(page)) faults.push(`${flood} no block picked`);
      const opened = await layout();
      if (opened.cardTop !== plain?.cardTop || opened.cardOver.length) faults.push(`${flood} card at ${opened.cardTop}, over ${opened.cardOver.join(' and ') || 'nothing'}`);
      if (opened.cut) faults.push(`${flood} card cut off`);
      if (shots) await page.screenshot({ path: join(shots, `check-key-${flood}-${width}x${height}.png`) });
    }
    report(faults.length === 0, `${width}x${height} an opened card is whole, and it and the flood key leave the fires legend and controls clear`, faults.join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }


  // 15: phone layout. The places leave most of the map free, and the block card and the legend all of it, nothing
  // scrolls sideways at 200% and 400% zoom or on a phone, and a wheel over the map scrolls the page as
  // far as the credits. 721 to 960 px (tablets, sideways phones, desktop zoom) is one column too.
  if (inPart(3)) for (const [width, height, touch] of [[390, 844, true], [360, 740], [720, 450], [320, 256], [721, 900], [768, 1024, true], [844, 390, true], [960, 600]]) {
    const size = `${width}x${height}`;
    const { page, context, seen } = await open('/?view=3d&ward=S13002976&flood=river-medium&traffic=1&at=55.8606,-4.2600,15,50,-24', { viewport: { width, height }, hasTouch: Boolean(touch) });
    await settle(page);
    const faults = [];
    const stage = () => page.evaluate(() => {
      const area = (box) => (box ? box.width * box.height : 0);
      const map = document.querySelector('.city-stage').getBoundingClientRect();
      const covers = ['.city-places-menu', '.city-stage .city-fires-legend', '.maplibregl-ctrl-group', '.city-map-credit']
        .map((selector) => document.querySelector(selector)?.getBoundingClientRect()).filter(Boolean);
      return { covered: covers.reduce((total, box) => total + area(box), 0) / area(map), bottom: map.bottom,
        menu: document.querySelector('.city-places-menu')?.open };
    });
    const before = await stage();
    if (before.covered > (width <= 320 ? 0.35 : 0.2)) faults.push(`controls cover ${(before.covered * 100).toFixed(0)}% of the map`);
    if (before.menu !== false) faults.push('the places are not in a closed menu');
    if (!await pickBlock(page)) faults.push('no block picked');
    // At 400% zoom the window is shorter than the map: bring the legend into view to look at it.
    await page.evaluate(() => document.querySelector('.city-fires-legend').scrollIntoView({ block: 'center' }));
    const opened = await page.evaluate(() => {
      const card = document.querySelector('.city-pick')?.getBoundingClientRect();
      const stageBox = document.querySelector('.city-stage').getBoundingClientRect();
      const legend = document.querySelector('.city-fires-legend');
      const lines = [...legend.querySelectorAll('strong, li')].flatMap((part) => [...part.getClientRects()]);
      return {
        cardOnMap: card ? card.top < stageBox.bottom - 1 : null,
        legendCovered: lines.some((line) => [line.left + 2, line.right - 2].some((x) => !legend.contains(document.elementFromPoint(x, (line.top + line.bottom) / 2)))),
      };
    });
    if (opened.cardOnMap !== false) faults.push('the block card is over the map');
    if (opened.legendCovered) faults.push('the card covers the fires legend');
    // Every list and note opened, SEPA's limits with their long web address among them.
    await page.evaluate(() => document.querySelectorAll('.city-view details').forEach((item) => { item.open = true; }));
    await page.waitForTimeout(300);
    const wide = await sideways(page);
    if (wide > 0) faults.push(`scrolls sideways by ${wide}px`);
    // The open places menu would be under the pointer for the wheel check.
    await page.evaluate(() => { document.querySelector('.city-places-menu').open = false; });
    // The wheel over the map scrolls the page: a finger on the map must not trap it either.
    const box = await page.locator('.city-map canvas').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await frames(page);
    const before2 = await page.evaluate(() => [window.scrollY, window.cityMap.getZoom()]);
    await page.mouse.wheel(0, 240);
    await page.waitForFunction((was) => window.scrollY > was, before2[0], { timeout: 10_000, polling: 100 }).catch(() => {});
    await page.waitForTimeout(500);
    const after2 = await page.evaluate(() => [window.scrollY, window.cityMap.getZoom()]);
    if (!(after2[0] > before2[0]) || Math.abs(after2[1] - before2[1]) > 0.01) faults.push(`a wheel over the map did not scroll the page (scroll ${before2[0]} to ${after2[0]}, zoom ${before2[1]} to ${after2[1]})`);
    if (shots) await page.screenshot({ path: join(shots, `check-phone-${size}.png`) });
    const wheeled = await reachCredits(page);
    if (wheeled > 0) faults.push(`the wheel left the end of the credits ${wheeled}px below the screen`);
    let unswiped = false;
    let dragged = false;
    if (touch) {
      // Where neither simulated finger moves any page at all they say nothing about this one, and what the page
      // itself does with a finger on the map, asked in every case, has to answer alone.
      const finger = await workingFinger(context, Math.round(width / 2), Math.round(height / 3));
      unswiped = !finger;
      dragged = finger === dragUp;
      const swiped = finger ? await reachCredits(page, finger) : 0;
      if (swiped > 0) faults.push(`a finger left the end of the credits ${swiped}px below the screen, though it scrolls a bare page`);
      const held = await heldBy(page);
      if (held) faults.push(`the map holds a finger: ${held}`);
    }
    report(faults.length === 0, `${size} the card, places and legend leave the map free, nothing scrolls sideways and the page scrolls over the map`,
      [...faults, ...(dragged ? ['swiped with separate touch events, as the scroll gesture moves no page on this machine'] : []),
        ...(unswiped ? ['no simulated finger moves any page on this machine, so none was swiped'] : [])].join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(3)) {
    // The wide layout keeps the wheel for the map.
    const { page, context } = await open('/?view=3d&at=55.8606,-4.2600,15,50,-24');
    await settle(page);
    const box = await page.locator('.city-map canvas').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const zoom = await page.evaluate(() => window.cityMap.getZoom());
    await page.mouse.wheel(0, -300);
    const zoomed = await page.waitForFunction((was) => window.cityMap.getZoom() > was, zoom).then(() => true, () => false);
    report(zoomed, '1440x900 the wheel over the map zooms it');
    await context.close();
  }
  if (inPart(3)) {
    // The small-screen menu moves the camera, closes, and says so.
    const { page, context } = await open('/?view=3d&at=55.8606,-4.2600,15,50,-24', { viewport: PHONE });
    await settle(page);
    const start = await moved(page);
    await page.evaluate(recordAnnouncements);
    await page.getByText('Fly to a place').click();
    await page.getByRole('button', { name: 'The Clyde' }).click();
    await page.waitForFunction(() => !window.cityMap.isMoving());
    const closed = await page.locator('.city-places-menu').evaluate((menu) => !menu.open);
    report(closed && await moved(page) !== start && await announced(page) === 'Moved the map to The Clyde.',
      '390x844 a place in the menu moves the map, closes the menu and is announced');
    await context.close();
  }

  // 16: layout faults found in the first pass. The year labels never overlap, an open ward table never
  // shrinks the map, and every stop of the keyboard shows its whole ring on screen.
  if (inPart(4)) for (const [width, height] of [[1440, 900], [1366, 650], [961, 600], [768, 1024], [844, 390], [390, 844], [320, 568]]) {
    const size = `${width}x${height}`;
    const { page, context, seen } = await open('/?view=3d&ward=S13002976&flood=river-medium&traffic=1', { viewport: { width, height } });
    await settle(page);
    const faults = [];
    const labels = await page.evaluate(() => {
      const [a, b] = [...document.querySelectorAll('.city-fires-year-labels > span')].map((span) => span.getBoundingClientRect());
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    });
    if (labels) faults.push('the Observed and Forecast labels overlap');
    const heightOfMap = () => page.locator('.city-stage').evaluate((node) => node.getBoundingClientRect().height);
    const mapHeight = await heightOfMap();
    await page.evaluate(() => { document.querySelector('.city-fires-table').open = true; });
    await page.waitForTimeout(300);
    if (Math.abs(await heightOfMap() - mapHeight) > 1) faults.push(`opening the ward table changed the map height from ${mapHeight}`);
    // Tab from the top of the page through every stop.
    const names = [];
    for (let stop = 0; stop < 160; stop += 1) {
      await page.keyboard.press('Tab');
      const ring = await focusRing(page);
      if (!ring) break;
      if (names.length > 3 && names[0] === ring.name) break;
      names.push(ring.name);
      if (!ring.drawn) faults.push(`${ring.name}: no focus ring`);
      if (ring.clippedBy.length) faults.push(`${ring.name}: ring clipped by ${ring.clippedBy.join(', ')}`);
      if (ring.moved) faults.push(`${ring.name}: scrolled a frame that hides its overflow`);
      if (!ring.onScreen) faults.push(`${ring.name}: focus left the screen`);
    }
    const order = ['Skip the map', '3D map of Glasgow', 'Zoom in'].map((name) => names.indexOf(name));
    if (order.some((at) => at < 0) || !(order[0] < order[1] && order[1] < order[2])) faults.push(`unexpected order near the map: ${names.slice(0, 8).join(' | ')}`);
    if (names.indexOf('Table of all 23 wards') < names.findIndex((name) => /^Financial year$/.test(name))) faults.push('the ward table comes before the year slider');
    report(faults.length === 0, `${size} year labels apart, the open ward table keeps the map height, ${names.length} keyboard stops show a whole ring`, [...new Set(faults)].slice(0, 4).join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 17: "Load new readings" keeps keyboard focus and the readings while it loads.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?view=3d&traffic=1');
    await page.getByRole('button', { name: 'Load new readings' }).focus();
    await page.keyboard.press('Enter');
    const named = await page.evaluate(() => document.activeElement.textContent);
    await page.waitForTimeout(500);
    await page.waitForFunction(() => document.activeElement.textContent === 'Load new readings').catch(() => {});
    const after = await page.evaluate(() => [document.activeElement.textContent, /council reading(s have| has) a usable value/.test(document.body.textContent)]);
    report(/new readings/.test(named) && after[0] === 'Load new readings' && after[1], 'Load new readings keeps focus while loading and afterwards, and the readings stay', `${named} / ${after.join(', ')}`);
    quiet.push(...seen.errors);
    await context.close();
  }

  // 18: failed flood tiles say so, offer Retry, and the notice goes once the tiles load.
  if (inPart(4)) {
    const tiles = /\/data\/city3d\/floods\/.*\.pbf$/;
    const { page, context, seen } = await open('/?view=3d&ward=S13002976&flood=river-medium&at=55.8575,-4.2650,14.5,0,0', { block: tiles });
    const retry = page.getByRole('button', { name: 'Retry the flood tiles' });
    const shown = await retry.waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await context.unroute(tiles);
    if (shown) await retry.click();
    await page.waitForFunction(() => !document.body.textContent.includes('flood extent tiles could not load'), undefined, { timeout: 60_000 }).catch(() => {});
    await settle(page);
    const drawn = await page.evaluate(() => (window.cityMap.getLayer('flood-extent') ? window.cityMap.queryRenderedFeatures({ layers: ['flood-extent'] }).length : 0));
    const gone = !(await page.getByText(/flood extent tiles could not load/).count());
    report(shown && gone && drawn > 0, 'failed flood tiles offer Retry; after it the notice clears and the extent is drawn', `retry ${shown}, notice gone ${gone}, ${drawn} features`);
    seen.bad.length = 0;
    await context.close();
  }

  // 19: relief from the terrain tiles, with the ground itself at exaggeration 1, and the height lines, in
  // light and Night mode.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?view=3d&at=55.8600,-4.1900,11.4,55,10');
    for (const night of [false, true]) {
      await page.getByLabel('Night mode').setChecked(night);
      await settle(page);
      await page.waitForTimeout(800);
      const state = await page.evaluate(() => ({ layer: window.cityMap.getLayer('relief')?.type, terrain: window.cityMap.getTerrain() }));
      const withRelief = await page.locator('.city-map canvas').screenshot();
      await page.evaluate(() => window.cityMap.setLayoutProperty('relief', 'visibility', 'none'));
      await settle(page);
      await page.waitForTimeout(800);
      const without = await page.locator('.city-map canvas').screenshot();
      await page.evaluate(() => window.cityMap.setLayoutProperty('relief', 'visibility', 'visible'));
      const share = await changed(page, withRelief, without);
      report(state.layer === 'hillshade' && state.terrain.exaggeration === 1 && share > 0.01,
        `${night ? 'Night' : 'day'} the hills show as relief and the terrain stays at exaggeration 1`, `${(share * 100).toFixed(1)}% of pixels differ`);
      // Its key is always on the page, so the height lines must be on the map too.
      const lines = (visibility) => page.evaluate((value) => ['contours', 'contours-bold'].forEach((id) => window.cityMap.setLayoutProperty(id, 'visibility', value)), visibility);
      await settle(page);
      await lines('none');
      await settle(page);
      await page.waitForTimeout(800);
      const lineShare = await changed(page, withRelief, await page.locator('.city-map canvas').screenshot());
      await lines('visible');
      report(lineShare > 0.005, `${night ? 'Night' : 'day'} the height lines are drawn`, `${(lineShare * 100).toFixed(1)}% of pixels differ`);
    }
    quiet.push(...seen.errors);
    await context.close();
  }

  // 20: ward text and credits. Every ward's list of tallest blocks matches its file, a block can be
  // shown on the map, and the credits name every layer with a source, licence and date. No file is missing.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?view=3d');
    const wrong = [];
    for (const { properties: { ward_id: id, ward_name: name } } of wards.features) {
      const text = readData(`wards/${id}.json`);
      await page.getByLabel('Ward', { exact: true }).selectOption(id);
      const want = text.blocks.tallest;
      await page.waitForFunction(({ uids }) => {
        const items = [...document.querySelectorAll('.city-blocks li')];
        return items.length === uids.length && uids.every((uid, at) => items[at].textContent.includes(`(${uid})`));
      }, { uids: want }).catch(async () => {
        // What the page shows instead: a lost choice names another ward, and a failed request its error.
        const chosen = await page.getByLabel('Ward', { exact: true }).inputValue();
        const linked = new URL(page.url()).searchParams.get('ward');
        const shown = (await page.locator('.city-blocks').innerText()).replace(/\s+/g, ' ').slice(-300);
        wrong.push(`${name} (${id}) list differs from its file: ward ${chosen} chosen, ${linked} in the link, panel ends "${shown}"`);
      });
      if (text.streets.included === false && !(await page.locator('.city-blocks').getByText(text.streets.reason, { exact: false }).count())) wrong.push(`${name} does not say why street names are missing`);
    }
    report(wrong.length === 0, 'all 23 wards show their tallest blocks and the reason for missing street names from the ward text files', wrong.slice(0, 3).join('; '));
    const first = readData('wards/S13002976.json').blocks.tallest[0];
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002976');
    const home = await moved(page);
    await page.getByRole('button', { name: new RegExp(`Show on map\\s*:\\s*${first}`) }).click();
    await page.waitForFunction(() => !window.cityMap.isMoving());
    report(await moved(page) !== home && (await blockState(page, first)).picked === true, 'Show on map flies to the block and marks it');

    await page.getByText('All sources, licences and limits').click();
    const entries = await page.locator('.city-credits li').evaluateAll((items) => items.map((item) => ({
      text: item.textContent,
      links: [...item.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')]),
    })));
    const credits = entries.map(({ text }) => text);
    const layers = { Buildings: 'buildings', Terrain: 'terrain', 'Height lines': 'contours', 'Fires and ward shapes': 'fires', 'Flood extents': 'floods', 'Ward text': 'wards_text' };
    const missing = Object.entries(layers).filter(([layer, id]) => {
      const entry = entries.find(({ text }) => text.startsWith(layer));
      if (!entry || /no source record/.test(entry.text)) return true;
      // A record that combines sources says "Licences:" and links each one; the others have the one.
      const several = readData(`sources/${id}.json`).licences ?? [];
      // The fire record's date is when its counts were published, and it is labelled as that.
      const date = `${id === 'fires' ? 'SFRS counts published' : 'Date'}: \\d{4}-\\d{2}-\\d{2}`;
      if (!new RegExp(`${several.length ? 'Licences' : 'Licence'}: .+\\. ${date}`).test(entry.text)) return true;
      return !several.every((item) => entry.text.includes(`${item.for} ${item.name}`)
        && entry.links.some(([name, href]) => name === item.name && href === item.url));
    }).map(([layer]) => layer);
    const sepa = readData('sources/floods.json').attribution.slice(0, 40);
    report(missing.length === 0 && credits.some((text) => text.startsWith('Flood extents:') && text.includes(sepa)),
      'the credits name every data layer with its source, licence, date and SEPA\'s credit line', missing.join(', '));
    report(seen.bad.length === 0, 'no missing file for ward text, credits or floods', seen.bad.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 21: reduced motion. A place is reached by a jump, and the years step instead of playing.
  if (inPart(4)) {
    const reduced = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
    reduced.setDefaultTimeout(SLOW_MS);
    await reduced.addInitScript(() => { window.cityCheck = true; });
    await reduced.route(/^https:\/\/(tiles\.openfreemap\.org|api\.glasgow\.gov\.uk)\//, (route) => route.fulfill({ body: '', contentType: 'application/x-protobuf', headers: { 'access-control-allow-origin': '*' } }));
    const quietPage = await reduced.newPage();
    await quietPage.goto(origin + '/?view=3d');
    await quietPage.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    await quietPage.getByRole('button', { name: 'George Square' }).click();
    const flying = await quietPage.evaluate(() => window.cityMap.isMoving());
    report(!flying && await quietPage.getByRole('button', { name: 'Next year' }).count() === 1, 'with reduced motion a place is a jump, not a flight, and Play becomes Next year');
    await reduced.close();
  }

  // 22: a click picks the block drawn under the pointer, or nothing on open ground. Each block is painted a
  // flat colour of its own and all else white, so the picture says what the click should give.
  if (inPart(4)) {
    const views = [
      // Blocks here run from the picture back past the camera, where MapLibre's own hit test goes wrong.
      '55.85893,-4.2519,17,55,0', '55.87105,-4.12839,17,55,0',
      // The camera of "Show on map" for the tallest block of Southside Central.
      (({ lat, lon }) => `${lat},${lon},17,55,0`)(readData('wards/S13002974.json').block_details.NS56SE_677),
      '55.85295,-4.12122,15.5,60,304', '55.85620,-4.25850,15.9,60,298', '55.86060,-4.25080,16,60,336',
      '55.86060,-4.25080,18.6,70,150', '55.86060,-4.25080,13.4,70,-60', '55.86200,-4.25780,16,0,20',
    ];
    const squares = ['NS56NW', 'NS56NE', 'NS56SW', 'NS56SE', 'NS66NW', 'NS66NE', 'NS66SW', 'NS66SE'];
    const levels = (uid) => {
      const n = (squares.indexOf(uid.slice(0, 6)) * 7919 + Number(uid.slice(7))) % 64_000;
      return [1, 40, 1600].map((step) => 20 + 5 * (Math.floor(n / step) % 40));
    };
    // MapLibre adds 3% of white to every block.
    const paints = (uid) => levels(uid).map((value) => value + 7.65);
    // These two share walls, where either may show (docs/CITY3D.md, known limits).
    const twins = { NS56NE_7361: 'NS56NE_7362', NS56NE_7362: 'NS56NE_7361' };
    // Ground seen through a gap thinner than a pixel is mixed with the blocks beside it: neither white nor a
    // colour that any block is painted. A block drawn there would have its own colour, and still fails.
    const mixed = (colour) => colour.some((value) => value < 253) && colour.some((value) => Math.abs(((value - 7.65) % 5) - 2.5) < 1.5);
    const { page, context, seen } = await open('/?view=3d');
    const faults = [];
    const count = { clicks: 0, blocks: 0 };
    for (const at of views) {
      const [lat, lon, zoom, pitch, bearing] = at.split(',').map(Number);
      await page.evaluate(([camera, names]) => {
        const map = window.cityMap;
        const n = ['%', ['+', ['*', 7919, ['match', ['slice', ['get', 'uid'], 0, 6], ...names.flatMap((name, i) => [name, i]), 0]], ['to-number', ['slice', ['get', 'uid'], 7]]], 64_000];
        const level = (step) => ['+', 20, ['*', 5, ['%', ['floor', ['/', n, step]], 40]]];
        for (const { id, type } of map.getStyle().layers) {
          if (type === 'background') map.setPaintProperty(id, 'background-color', '#fff');
          else if (type !== 'fill-extrusion') map.setLayoutProperty(id, 'visibility', 'none');
          else {
            map.setPaintProperty(id, 'fill-extrusion-color', ['rgb', level(1), level(40), level(1600)]);
            map.setPaintProperty(id, 'fill-extrusion-vertical-gradient', false);
          }
        }
        map.setLight({ intensity: 0, color: '#fff' });
        map.setSky({ 'sky-color': '#fff', 'horizon-color': '#fff', 'fog-color': '#fff' });
        map.jumpTo(camera);
      }, [{ center: [lon, lat], zoom, pitch, bearing }, squares]);
      await settle(page);
      const box = await page.locator('.city-map canvas').boundingBox();
      const points = [0.1, 0.35, 0.6, 0.85].flatMap((row) => [0.13, 0.31, 0.49, 0.67, 0.85].map((column) => [Math.round(box.width * column), Math.round(box.height * row)]));
      const picture = await page.locator('.city-map canvas').screenshot();
      // The clicked pixel first, then those around it, for a click on an edge.
      const colours = await page.evaluate(async ([base64, spots]) => {
        const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const context2d = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        context2d.drawImage(bitmap, 0, 0);
        return spots.map(([x, y]) => [[0, 0], [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
          .map(([dx, dy]) => [...context2d.getImageData(x + dx, y + dy, 1, 1).data].slice(0, 3)));
      }, [picture.toString('base64'), points]);
      for (const [i, [x, y]] of points.entries()) {
        const [px, py] = [Math.round(box.x) + x, Math.round(box.y) + y];
        if (!await page.evaluate(([left, top]) => document.elementFromPoint(left, top)?.tagName === 'CANVAS', [px, py])) continue;
        await page.mouse.click(px, py);
        await page.waitForTimeout(50);
        const card = page.locator('.city-pick');
        const uid = await card.count() ? (await card.textContent()).match(/Footprint (\S+)\./)[1] : null;
        if (!uid && mixed(colours[i][0])) continue;
        const wants = uid ? [uid, twins[uid]].filter(Boolean).map(paints) : [[255, 255, 255]];
        count.clicks += 1;
        count.blocks += uid ? 1 : 0;
        if (!colours[i].some((colour) => wants.some((want) => colour.every((value, channel) => Math.abs(value - want[channel]) <= 2)))) faults.push(`${uid ?? 'nothing'} at ${x},${y} of ${at}`);
      }
    }
    report(count.blocks >= 40 && count.clicks - count.blocks >= 20 && faults.length === 0, 'a click picks the block drawn under the pointer, or nothing on open ground',
      `${faults.length} wrong of ${count.clicks} clicks, ${count.blocks} on blocks${faults.length ? `: ${faults.slice(0, 3).join('; ')}` : ''}`);
    quiet.push(...seen.errors);
    await context.close();
  }

  // 23: Back to the page as it opened shows the opening camera again, and leaves its link as it was.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?view=3d');
    const start = await moved(page);
    const away = [];
    for (let visit = 0; visit < 2; visit += 1) {
      if (visit) await page.goForward();
      else await page.getByLabel('Ward', { exact: true }).selectOption('S13002975');
      await arrive(page);
      away.push(await moved(page));
      await page.goBack();
      await arrive(page);
    }
    const { search } = new URL(page.url());
    report(!away.includes(start) && await moved(page) === start && search === '?view=3d', 'Back to the page as it opened returns to the opening camera', search);
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(4)) {
    // An entry with a camera and no ward shows that camera again, as its link does.
    const { page, context, seen } = await open('/?view=3d&at=55.87000,-4.30000,14.00,45,10');
    const start = await moved(page);
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002975');
    await arrive(page);
    const away = await moved(page);
    await page.goBack();
    await arrive(page);
    const { search } = new URL(page.url());
    report(away !== start && await moved(page) === start && search === '?view=3d&at=55.87000,-4.30000,14.00,45,10', 'Back to an entry with a camera and no ward returns to that camera', search);
    quiet.push(...seen.errors);
    await context.close();
  }

  if (inPart(4)) {
    // The default ward chosen in the table is an entry of its own, even if another is chosen during the flight to it.
    const link = '?view=3d&at=55.84685,-4.21638,14.00,45,0';
    const { page, context, seen } = await open(`/${link}`);
    const start = await moved(page);
    await page.getByText('Table of all 23 wards').click();
    const choose = (name) => page.getByRole('button', { name, exact: true }).click();
    const back = async () => {
      await page.goBack();
      await arrive(page);
    };
    await choose('Anderston/City/Yorkhill');
    await page.waitForTimeout(800);
    await choose('Calton');
    await page.evaluate(recordAnnouncements);
    await back();
    const shown = await moved(page);
    const named = new URL(page.url()).searchParams.get('ward') === 'S13002976';
    const said = await announced(page);
    const chosen = await page.getByLabel('Ward', { exact: true }).inputValue();
    // Without an entry of its own, the next step Back would leave the page.
    if (named) await back();
    const first = named && await moved(page) === start && new URL(page.url()).search === link;
    // The same ward framed by its own link.
    await page.goto(`${origin}/?view=3d&ward=S13002976`);
    await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    const framed = await moved(page);
    report(shown === framed && chosen === 'S13002976' && said === 'Showing Anderston/City/Yorkhill on the map.' && first,
      'Back to the default ward chosen in the table frames and names it, and Back again returns to the link', `${shown}, link ${framed}, ${said}`);
    quiet.push(...seen.errors);
    await context.close();
  }

  // 14: the other views load nothing from the 3D view.
  if (inPart(3)) for (const path of ['/', '/?view=map']) {
    const { page, context, seen } = await open(path, { ready: false });
    await page.waitForLoadState('networkidle');
    const extra = seen.requests.filter((url) => url.includes('/data/city3d/') || VIEW_CHUNKS.test(url));
    report(extra.length === 0, `${path} requests no 3D data or code`, extra.slice(0, 3).join(', '));
    await context.close();
  }

  report(quiet.length === 0, 'no CSP violation, console error or uncaught page error with traffic off', quiet.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `${failures.length} check(s) failed` : '3D view check passed');
exit(failures.length ? 1 : 0);
