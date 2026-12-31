/**
 * `npm run build && npm run check:city3d [-- --shots DIR] [--part 1..5]`: serve dist/ with the Vercel header
 * policy and check the map in headless Chromium (software WebGL). OpenFreeMap and the council
 * traffic feed are stubbed, so the run is repeatable and needs no network.
 * --part runs one of five groups of checks, of about equal length, so that CI can run them side by
 * side. Without it, all of them run.
 */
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
const PARTS = [1, 2, 3, 4, 5];
const part = argv.includes('--part') ? Number(argv[argv.indexOf('--part') + 1]) : null;
if (part !== null && !PARTS.includes(part)) throw new Error(`--part takes one of ${PARTS.join(', ')}`);
const inPart = (number) => part === null || part === number;
const readData = (name) => JSON.parse(readFileSync(join(root, 'data/city3d', name), 'utf8'));
const wards = readData('wards.geojson');

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const BUDGET = 3_000_000;
const INVESTIGATE = 1_600_000;
const MAP_CHUNKS = /\/assets\/(cityMap|maplibre-gl)/;
// The map opens flat on the whole city. Checks that need blocks around them start over the centre instead.
const CENTRE = '/?at=55.8606,-4.2508,15,60,-24';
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

/**
 * One street tile, the same for every place, as the street map makes them: in its middle a building 30 m high and about
 * 145 m wide at Manchester with a restaurant inside, "Stub Street" south of it, and a motorway junction, which is a point.
 */
const STREET_TILE = Buffer.from('GmUKCGJ1aWxkaW5nEhwIARIEAAABARgDIhAJuB64HhqQAwAAkAOPAwAPGg1yZW5kZXJfaGVpZ2h0GhFyZW5kZXJfbWluX2hlaWdodCIJGQAAAAAAAD5AIgkZAAAAAAAAAAAogCB4Ahp/ChN0cmFuc3BvcnRhdGlvbl9uYW1lEhUIARIEAAABARgCIgkJ0A+wIgqgHwASEQgCEgQCAgEDGAEiBQnoILAiGgRuYW1lGgVjbGFzcxoDcmVmIg0KC1N0dWIgU3RyZWV0IgcKBW1pbm9yIgMKATEiCgoIbW90b3J3YXkogCB4AhpACgNwb2kSEQgBEgQAAAEBGAEiBQmAIIAgGgRuYW1lGgVjbGFzcyIGCgRTdHViIgwKCnJlc3RhdXJhbnQogCB4Ag==', 'base64');
/** The middle of one such tile, in Manchester. */
const STUB_BUILDING = '53.48151,-2.25220';
/** The middle of another, in Oldham, which holds a building with an estimate of its people (public/data/residents). */
const LIVED_IN_BUILDING = '53.54684,-2.18628';
/** The middle of another, in London, which lies inside a building with the level "High" (public/data/uk-risk-buildings). */
const LISTED_BUILDING = '51.51558,0.01099';
/** A small area in Leeds with shops that count, and a commercial score with room for more. */
const SHOP_AREA = 'E08000035.E01011269';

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
async function open(path, { viewport = DESKTOP, block, style, noWebGL = false, ready = true, hasTouch = false, init, streetTile = '' } = {}) {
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
    if (url.startsWith('https://tiles.openfreemap.org/stub/')) return route.fulfill({ body: streetTile, contentType: 'application/x-protobuf', headers });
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
/** Opens or closes the menu, which holds the places, the switches and the lists. */
async function menu(page, open = true) {
  const button = page.locator('.city-menu-button');
  if ((await button.getAttribute('aria-expanded') === 'true') !== open) await button.click();
}
const setNight = async (page, on) => {
  await menu(page);
  await page.getByLabel('Night mode').setChecked(on);
  await menu(page, false);
};
/** Clicks around the middle of the map, where no glass lies over it, until a block is picked, and returns its uid. */
/** The block that a card's last lines name. */
const uidOf = (text) => text.match(/One outline \((\S+)\)/)[1];
async function pickBlock(page) {
  const box = await page.locator('.city-map canvas').boundingBox();
  for (const [dx, dy] of [[0.5, 0.6], [0.45, 0.55], [0.55, 0.65], [0.5, 0.75], [0.35, 0.6], [0.65, 0.5], [0.7, 0.45], [0.5, 0.35], [0.6, 0.3], [0.4, 0.3], [0.6, 0.22]]) {
    const [x, y] = [box.x + box.width * dx, box.y + box.height * dy];
    if (!await page.evaluate((at) => document.elementFromPoint(...at)?.tagName === 'CANVAS', [x, y])) continue;
    await page.mouse.click(x, y);
    const card = page.locator('.city-pick');
    if (await card.count()) return uidOf(await card.textContent());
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
/** Chooses a place in the menu, and leaves the menu closed. */
const fly = async (page, place) => {
  await menu(page);
  await page.getByRole('button', { name: place, exact: true }).click();
  await menu(page, false);
};

/** The focused element: where its ring is, and whether anything clips it or the page has been scrolled away from the header. */
const focusRing = (page) => page.evaluate(() => {
  const active = document.activeElement;
  if (!active || active === document.body) return null;
  // The ward menu and the slider lie unseen over what they change, which wears their ring.
  const el = active.matches('#city-ward') ? active.closest('.city-ward-name')
    : active.matches('.city-track input') ? document.querySelector('.city-lens') : active;
  const box = el.getBoundingClientRect();
  // 3px outline and 2px offset; the map canvas and the map buttons draw theirs inside.
  const reach = el.matches('canvas, .maplibregl-ctrl-group button') ? 0 : 5;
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
  // The map's own ring is drawn by its stage.
  const drawn = el.matches('canvas') ? getComputedStyle(el.closest('.city-stage'), '::after').borderTopStyle === 'solid'
    : outline.outlineStyle !== 'none' && parseFloat(outline.outlineWidth) >= 2;
  const name = (active.getAttribute('aria-label') || active.labels?.[0]?.innerText || active.innerText || active.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  // A frame that cannot scroll can still be scrolled by a focus inside it, which hides its own top.
  const moved = [...document.querySelectorAll('.city-view, .city-main')].some((frame) => frame.scrollTop > 0 && getComputedStyle(frame).overflow === 'hidden');
  return { name, drawn, clippedBy, moved,
    onScreen: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth };
});
/** How far the page or the menu, the two things that scroll, can be scrolled sideways. */
const sideways = (page) => page.evaluate(() => {
  const inside = document.querySelector('.city-panels-scroll');
  return Math.max(document.documentElement.scrollWidth - innerWidth, inside.scrollWidth - inside.clientWidth);
});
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
/** Scrolls the open menu with a real wheel, or a finger, until the end of the credits is on screen. */
async function reachCredits(page, swipe) {
  await page.evaluate(() => { document.querySelector('.city-panels-scroll').scrollTop = 0; });
  await frames(page);
  const box = await page.locator('.city-panels-scroll').boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height * 0.8);
  const client = swipe ? await page.context().newCDPSession(page) : null;
  await page.mouse.move(x, y);
  const left = () => page.evaluate(() => Math.round(document.querySelector('.city-credits').getBoundingClientRect().bottom
    - Math.min(innerHeight, document.querySelector('.city-panels-scroll').getBoundingClientRect().bottom)));
  let still = 0;
  let below = await left();
  while (below > 0 && still < 5) {
    // From inside the menu the finger can only travel up to the top edge.
    if (swipe) await swipe(client, x, y);
    else await page.mouse.wheel(0, 600);
    // A slow machine can take seconds to show a scroll. A menu that is held never does.
    for (let wait = 0; wait < 20 && await left() >= below; wait += 1) await pause(100);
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
    const { page, context, seen } = await open('/', { viewport });
    const bytes = (await Promise.all(seen.bytes)).reduce((total, length) => total + length, 0);
    report(bytes < BUDGET, `${size} data until ready is under ${BUDGET} bytes`, `${bytes} bytes${bytes > INVESTIGATE ? ' (over 1.6 MB, investigate)' : ''}`);
    await fly(page, 'City centre');
    await arrive(page);
    await settle(page);
    await page.goto(`${origin}/?at=55.8606,-4.2508,11.2,50,0`);
    await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    report(seen.bad.length === 0, `${size} no missing city files at the opening, city centre and zoom 11.2 cameras`, seen.bad.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 3: no WebGL2.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?ward=S13002975', { noWebGL: true, ready: false });
    await page.getByRole('heading', { name: 'The full map is not available in this browser' }).waitFor();
    await slider(page).fill('0');
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002967');
    report((await figure(page)).includes('2009/10'), 'without WebGL2 the ward select and slider work');
    await page.locator('.city-fallback').getByRole('button', { name: /^Calton:/ }).press('Enter');
    report(await page.getByLabel('Ward', { exact: true }).inputValue() === 'S13002975' && new URL(page.url()).searchParams.get('ward') === 'S13002975',
      'without WebGL2 a ward can be chosen on the model of the wards');
    const heavy = seen.requests.filter((url) => MAP_CHUNKS.test(url) || /\.(pbf|png)$/.test(new URL(url).pathname) && url.includes('/data/'));
    report(heavy.length === 0, 'without WebGL2 no MapLibre chunk or tile is requested', heavy.slice(0, 3).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 5, 6, 7: every ward, a picked block through changes, forecast stripes.
  if (inPart(2)) {
    const { page, context, seen } = await open(CENTRE);
    const wrong = [];
    for (const { properties: { ward_id: id }, geometry } of wards.features) {
      await page.getByLabel('Ward', { exact: true }).selectOption(id);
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
      if (!drawn) wrong.push(id);
    }
    report(wards.features.length === 23 && wrong.length === 0, 'buildings are drawn in all 23 wards', wrong.join('; '));

    await fly(page, 'City centre');
    await arrive(page);
    await settle(page);
    const uid = await pickBlock(page);
    await settle(page);
    const before = seen.requests.filter((url) => url.includes('/buildings/'));
    await slider(page).fill('18');
    await setNight(page, true);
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
      await setNight(page, night);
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
    const { page, context, seen } = await open('/?at=55.87659,-4.22122,17,0,90', { viewport });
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
    const { page, context, seen } = await open(CENTRE, { viewport });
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
    await setNight(page, true);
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
    ['buildings', /\/data\/city3d\/buildings\//, 'Some buildings could not load.'],
    // The wide tiles are sources of their own, and each must be named when it alone fails.
    ...[11, 12].map((z) => [`z${z} buildings`, new RegExp(`/data/city3d/buildings/${z}/`), 'Some buildings could not load.']),
    ['traffic', /api\.glasgow\.gov\.uk/, 'Live traffic could not load.'],
    ['the flood map', /\/data\/city3d\/floods\.json/, 'The flood map could not load.'],
  ]) {
    const { page, context } = await open(layer === 'traffic' ? '/?traffic=live' : CENTRE, { block, ready: false });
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
      const { page, context, seen } = await open(CENTRE, { style, ready: false, init: unanswered ? holdStyleLimit : undefined });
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
      const { page, context } = await open(CENTRE, { style: (route) => route.fulfill({ status: 503, headers }) });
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
    const { page, context } = await open(CENTRE, { style: withLayer({ id: 'extra', type: 'line', source: 'other' }) });
    await settle(page);
    const kept = await drawn(page);
    report(kept.streets && kept.blocks > 0 && !(await page.getByText('Streets and names could not load.').count()),
      'a street layer on another source is left out and the streets stay');
    await context.close();

    // Street tiles, or their index, that never answer: the view is ready all the same and says what it shows.
    for (const [what, body, silent] of [['street tiles that never answer', STREETS, /\/stub\//], ['a street tile index that never answers', { ...STREETS, sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } } }, /\/planet$/]]) {
      const waiting = await open('/?ward=S13002975', { style: json(body), ready: false });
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
      const view = await open('/?at=55.87659,-4.22122,17,0,90', { style });
      const canvas = view.page.locator('.city-map canvas');
      const picks = async () => {
        await settle(view.page);
        const plain = await canvas.screenshot();
        const spot = await canvas.boundingBox();
        await view.page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
        const card = view.page.locator('.city-pick');
        const uid = await card.count() ? uidOf(await card.textContent()) : null;
        await settle(view.page);
        const drawn = await changed(view.page, plain, await canvas.screenshot()) > 0;
        if (uid) await card.getByRole('button', { name: 'Close' }).click();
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

  if (inPart(2)) {
    const { page, context, seen } = await open(CENTRE);
    const camera = () => page.evaluate(() => ({ bearing: window.cityMap.getBearing(), zoom: window.cityMap.getZoom() }));
    const canvas = await page.locator('.city-map canvas').boundingBox();
    await page.mouse.move(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.5);
    const start = await camera();
    let [turned, last] = [0, start.bearing];
    for (let slide = 0; slide < 30 && turned < 360; slide += 1) {
      for (let step = 0; step < 4; step += 1) await page.mouse.wheel(60, 2);
      await arrive(page);
      const { bearing } = await camera();
      turned += (bearing - last + 540) % 360 - 180;
      last = bearing;
    }
    const round = await camera();
    await page.waitForTimeout(400);
    await page.mouse.wheel(0, 400);
    await arrive(page);
    const zoomed = await camera();
    report(turned >= 360 && Math.abs(round.zoom - start.zoom) < 0.01 && zoomed.zoom < round.zoom - 0.1 && Math.abs(zoomed.bearing - round.bearing) < 0.01,
      'two fingers slid sideways turn the map all the way round, and the wheel still zooms', JSON.stringify({ turned: Math.round(turned), start, round, zoomed }));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(2)) {
    const { page, context, seen } = await open(CENTRE, { viewport: PHONE, hasTouch: true });
    const client = await context.newCDPSession(page);
    const fingers = (type, degrees) => {
      const [x, y, reach] = [195, 330, 90];
      const [across, down] = [Math.cos((degrees * Math.PI) / 180) * reach, Math.sin((degrees * Math.PI) / 180) * reach];
      return client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + across, y: y + down, id: 1 }, { x: x - across, y: y - down, id: 2 }] });
    };
    const before = await page.evaluate(() => window.cityMap.getBearing());
    await fingers('touchStart', 0);
    for (let degrees = 5; degrees <= 120; degrees += 5) {
      await fingers('touchMove', degrees);
      await pause(20);
    }
    await fingers('touchEnd');
    await arrive(page);
    const after = await page.evaluate(() => window.cityMap.getBearing());
    const twist = Math.abs((after - before + 540) % 360 - 180);
    report(twist > 80, 'on a phone two fingers twisted turn the map', `${Math.round(twist)} degrees for a twist of 120`);
    quiet.push(...seen.errors);
    await context.close();
  }

  if (inPart(5)) {
    const residents = readData('residents.json');
    const { page, context, seen } = await open(CENTRE);
    await page.waitForFunction(() => window.cityMap.getLayer('signs'));
    await settle(page);
    const middleOf = (layer, wanted) => page.evaluate(([id, uids]) => {
      const map = window.cityMap;
      for (const { properties, geometry } of map.queryRenderedFeatures({ layers: [id] })) {
        if (uids && !uids.includes(properties.uid)) continue;
        const ring = { Point: () => [geometry.coordinates], Polygon: () => geometry.coordinates[0] }[geometry.type]?.();
        if (!ring) continue;
        const { x, y } = map.project([0, 1].map((axis) => ring.reduce((sum, point) => sum + point[axis], 0) / ring.length));
        const top = map.queryRenderedFeatures([x, y], { layers: ['signs', 'buildings'].filter((name) => map.getLayer(name)) })[0];
        if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS' || top?.layer.id !== id || (uids && top.properties.uid !== properties.uid)) continue;
        return { x, y, ...properties };
      }
      return null;
    }, [layer, wanted]);
    const block = await middleOf('buildings', Object.keys(residents));
    if (block) await page.mouse.click(block.x, block.y);
    const card = page.locator('.city-pick');
    await card.getByText('home fires').waitFor().catch(() => {});
    await card.getByText('First engine').waitFor().catch(() => {});
    const facts = block ? await card.innerText() : 'no block with a range in view';
    const [low, high] = residents[block?.uid] ?? [];
    report(facts.includes(`About ${low} to ${high}`) && /Not a count of who is inside now/.test(facts) && /First engine/.test(facts) && /home fires a year for every 1,000 homes/.test(facts),
      'a Glasgow building shows its people as a range, who comes to a fire and the fires around it', facts.replace(/\s+/g, ' ').slice(0, 300));
    await page.goto(`${origin}/?at=55.86843,-4.25551,15.5,0,0`);
    await page.waitForSelector('.city-map[data-map-state="ready"]');
    await page.waitForFunction(() => window.cityMap.getLayer('signs'));
    await settle(page);
    const sign = await middleOf('signs');
    if (sign) await page.mouse.click(sign.x, sign.y);
    const told = sign ? await card.innerText() : 'no sign in view';
    report(/Cowcaddens Fire Station/.test(told) && /1 fire engine/.test(told) && /Next nearest/.test(told), 'a fire station has a sign, which opens its engines, crew and neighbours', told.replace(/\s+/g, ' ').slice(0, 200));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(5)) {
    const { page, context, seen } = await open('/?reach=now-first&hour=17&day=weekday&at=55.8655,-4.2965,16,0,0');
    await page.waitForFunction(() => window.cityMap.getLayer('reach'));
    await settle(page);
    const colours = () => page.evaluate(() => JSON.stringify(window.cityMap.getPaintProperty('reach', 'line-color')));
    const before = await colours();
    const street = await page.evaluate(() => {
      const map = window.cityMap;
      for (const { geometry, properties } of map.queryRenderedFeatures({ layers: ['reach'] })) {
        const line = geometry.type === 'LineString' ? geometry.coordinates : [];
        for (const { x, y } of line.map((at) => map.project(at))) {
          const block = map.queryRenderedFeatures([[x - 15, y - 15], [x + 15, y + 15]], { layers: ['buildings', 'signs'].filter((name) => map.getLayer(name)) });
          if (!block.length && document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y, drive: properties.drive };
        }
      }
      return null;
    });
    if (street) await page.mouse.click(street.x, street.y);
    const card = page.locator('.city-pick');
    await card.getByText('First engine').waitFor().catch(() => {});
    const told = street ? await card.innerText() : 'no street in view';
    report(/Yorkhill, about \d+ minutes/.test(told) && /usually \d+ to \d+ minutes/.test(told) && /An engine may be out/.test(told),
      'a pressed street says who comes, with a range and a caution', told.replace(/\s+/g, ' ').slice(0, 300));
    await page.locator('.reach-strip input[type="range"]').fill('3');
    await page.waitForFunction((was) => JSON.stringify(window.cityMap.getPaintProperty('reach', 'line-color')) !== was, before).catch(() => {});
    report(before !== await colours() && /at 03:00/.test(await page.getByTestId('reach-figure').innerText()),
      'another hour changes how far an engine gets', (await page.getByTestId('reach-figure').innerText()).replace(/\s+/g, ' '));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(5)) for (const [size, viewport] of [['laptop', DESKTOP], ['phone', PHONE]]) {
    const { page, context, seen } = await open('/?reach=now-first&hour=17&day=weekday&at=51.5322,-0.1058,14.5,0,0', { viewport });
    await page.waitForFunction(() => window.cityMap.getLayer('reach') && window.cityMap.queryRenderedFeatures({ layers: ['reach'] }).length > 20).catch(() => {});
    await settle(page);
    const figure = (await page.getByTestId('reach-figure').innerText().catch(() => 'no figure')).replace(/\s+/g, ' ');
    report(/% of the streets in London usually see the first engine within 8 minutes/.test(figure), `${size}: London shows how soon engines arrive`, figure);
    const street = await page.evaluate(() => {
      const map = window.cityMap;
      for (const { geometry } of map.queryRenderedFeatures({ layers: ['reach'] })) {
        for (const { x, y } of (geometry.type === 'LineString' ? geometry.coordinates : []).map((at) => map.project(at))) {
          const other = map.queryRenderedFeatures([[x - 15, y - 15], [x + 15, y + 15]], { layers: ['uk-buildings', 'signs'].filter((name) => map.getLayer(name)) });
          if (!other.length && document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
        }
      }
      return null;
    });
    if (street) await page.mouse.click(street.x, street.y);
    const card = page.locator('.city-pick');
    await card.getByText('First engine').waitFor().catch(() => {});
    const told = street ? (await card.innerText()).replace(/\s+/g, ' ') : 'no street in view';
    report(/First engine [A-Z].*, about \d+ minutes usually \d+ to \d+ minutes/.test(told) && !/June 2026/.test(told), `${size}: a pressed street in London says who comes`, told.slice(0, 300));
    if (shots) await page.screenshot({ path: join(shots, `reach-london-${size}.png`) });
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(5)) for (const [size, viewport] of [['laptop', DESKTOP], ['phone', PHONE]]) {
    const { page, context, seen } = await open('/?hour=17&day=weekday&at=55.8606,-4.2508,15,0,0', { viewport });
    await page.locator('.city-menu-button').click();
    await page.getByRole('button', { name: 'Start a fire, and watch the engines come' }).click();
    await page.getByText('Where is the fire?').first().waitFor();
    await page.mouse.click(viewport.width / 2, viewport.height / 5);
    const card = page.locator('.city-pick');
    await card.locator('.engines-list').waitFor().catch(() => {});
    await arrive(page);
    const slide = card.getByRole('slider', { name: 'Time since the call' });
    await slide.fill('250');
    await settle(page);
    const spot = () => page.evaluate(() => [...document.querySelectorAll('.engines-sign')].map((sign) => {
      const { x, y, width, height } = sign.getBoundingClientRect();
      return { fire: sign.matches('.engines-sign-fire'), x: x + width / 2, y: y + height, onMap: document.elementFromPoint(x + width / 2, y + height)?.tagName === 'CANVAS' };
    }));
    const before = await spot();
    const told = (await card.innerText()).replace(/\s+/g, ' ');
    report(/Fire on /.test(told) && /First engine, /.test(told) && /km\/h/.test(told) && /emergency call 999/.test(told), `${size}: a fire started on the map brings two engines, with their speed and a caution`, told.slice(0, 260));
    report(before.length === 3 && before.every(({ onMap }) => onMap), `${size}: the fire and both engines are in view, clear of the glass`, JSON.stringify(before));
    if (shots) await page.screenshot({ path: join(shots, `engines-${size}.png`) });
    await slide.fill('300');
    await settle(page);
    const after = await spot();
    report(after.some(({ x, y }, i) => Math.hypot(x - before[i].x, y - before[i].y) > 5), `${size}: an engine moves on as time goes by`);
    await card.getByRole('button', { name: 'Close' }).click();
    await page.waitForFunction(() => !window.cityMap.getLayer('engines') && !document.querySelector('.engines-sign'));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(5)) {
    const { page, context, seen } = await open('/?fire=51.5145,-0.0900&hour=12&day=weekday');
    await page.locator('.city-pick .engines-list').waitFor().catch(() => {});
    await arrive(page);
    await settle(page);
    const clear = await page.evaluate(() => [...document.querySelectorAll('.engines-sign')].map((sign) => {
      const { x, y, width, height } = sign.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height)?.tagName === 'CANVAS';
    }));
    report(clear.length === 3 && clear.every(Boolean), 'laptop: a fire whose ways reach far to the left is framed clear of the card there', JSON.stringify(clear));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(5)) {
    const { page, context, seen } = await open(`/?at=${STUB_BUILDING},16,0,0`, { streetTile: STREET_TILE });
    await settle(page);
    const { x, y } = await page.evaluate(([lat, lon]) => window.cityMap.project([lon, lat]), STUB_BUILDING.split(',').map(Number));
    await page.mouse.click(x, y);
    const card = page.locator('.city-pick');
    await card.getByText('home fires').waitFor().catch(() => {});
    await card.getByText('First engine').waitFor().catch(() => {});
    const facts = await card.count() ? await card.innerText() : 'no card';
    report(/Stub Street/.test(facts) && /30 m/.test(facts) && /1.place to eat/.test(facts) && /First engine Salford, about \d+ minutes/.test(facts.replace(/\s+/g, ' ')) && !/Nearest fire station/.test(facts) && /rank in England by how many fires/.test(facts) && /People living here\s+No estimate for this building/.test(facts),
      'a building outside Glasgow shows its street, height, what is inside, who comes to a fire and its area', facts.replace(/\s+/g, ' ').slice(0, 300));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(2)) {
    const { page, context, seen } = await open(`/?at=${LIVED_IN_BUILDING},16,0,0`, { streetTile: STREET_TILE });
    await settle(page);
    const { x, y } = await page.evaluate(([lat, lon]) => window.cityMap.project([lon, lat]), LIVED_IN_BUILDING.split(',').map(Number));
    await page.mouse.click(x, y);
    const people = page.locator('.city-pick').getByText(/About \d+ to \d+/);
    await people.waitFor().catch(() => {});
    const said = await people.count() ? await people.innerText() : 'no range';
    report(/^About \d+ to \d+\s+Estimate from the 2021 census\. Not a count of who is inside now\.$/.test(said),
      'a building in England shows its people as a range', said.replace(/\s+/g, ' '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 9b: with streets, terrain and buildings all failing, every notice can be read in full, scrolling the notes at most.
  if (inPart(4)) for (const [width, height] of [[1366, 650], [1280, 720], [961, 600]]) {
    const { page, context } = await open(`${CENTRE}&flood=river-medium`, { viewport: { width, height }, block: /tiles\.openfreemap\.org|\/data\/city3d\/(terrain|buildings)\//, ready: false });
    const notices = page.locator('.city-notes > .city-notice');
    await page.waitForFunction(() => document.querySelectorAll('.city-notes > .city-notice').length === 3, undefined, { timeout: 60_000 }).catch(() => {});
    const heights = await notices.evaluateAll((items) => items.map((item) => {
      item.scrollIntoView({ block: 'nearest' });
      const box = item.getBoundingClientRect();
      const holder = document.querySelector('.city-notes').getBoundingClientRect();
      return item.scrollHeight <= item.clientHeight + 1 && box.top >= holder.top - 0.5 && box.bottom <= holder.bottom + 0.5
        && item.contains(document.elementFromPoint(box.left + 5, (box.top + box.bottom) / 2));
    }));
    report(heights.length === 3 && heights.every(Boolean), `${width}x${height} all three failure notices can be read in full`, `${heights.filter(Boolean).length} of ${heights.length} whole`);
    await context.close();
  }

  // 10: the ward table at 400% zoom (320x256) and on a small phone: tabbing shows each ward's
  // whole row, not hidden under the header or cut off at the side.
  if (inPart(4)) for (const viewport of [{ width: 320, height: 256 }, { width: 320, height: 568 }]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open(CENTRE, { viewport });
    await menu(page);
    await page.getByText('All 23 wards').click();
    await page.getByText('All 23 wards').focus();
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
        return { name: button.textContent, ok: cells.length === 2 && cells.every(seen) };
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
    const { page, context, seen } = await open(`/?ward=${ward}&flood=river-medium&at=55.8575,-4.2650,14.5,0,0`);
    await page.waitForFunction((id) => window.cityMap.getFeatureState({ source: 'buildings', sourceLayer: 'buildings', id }).flooded, listed[0]);
    await settle(page);
    const drawn = () => page.evaluate(() => (window.cityMap.getLayer('flood-extent')
      ? window.cityMap.queryRenderedFeatures({ layers: ['flood-extent'] }).length : 0));
    report(await drawn() > 0, 'a flood link draws the extent and marks the listed blocks');
    if (shots) await page.screenshot({ path: join(shots, 'check-flood.png') });
    await menu(page);
    await page.getByRole('combobox', { name: 'Flood map' }).selectOption({ label: 'Off' });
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
    const { page, context, seen } = await open('/?ward=S13002971&flood=coastal-low&at=55.8640,-4.3200,13.5,0,0', { viewport });
    const key = page.getByRole('group', { name: 'Flood map key' });
    const box = await key.boundingBox();
    const legend = await page.locator('.city-legend').boundingBox();
    report((await key.textContent()).includes("SEPA's map shows: Coastal flooding, low likelihood")
      && box.y >= 0 && box.y + box.height <= legend.y && legend.y + legend.height <= viewport.height,
    `${size} the flood key is on the first screen, clear of the fires legend`);
    const picture = async () => {
      await settle(page);
      await page.waitForTimeout(1000);
      return page.locator('.city-map canvas').screenshot();
    };
    let shown = await picture();
    for (const night of [true, false]) {
      await setNight(page, night);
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

  // 13: at short and small sizes the colours can be read in full, with floods on the whole key with SEPA's credit
  // is in sight, and an opened block card is whole and leaves the ward, its number and the colours clear.
  if (inPart(5)) for (const [width, height] of [[1366, 650], [1366, 633], [1280, 650], [1280, 720], [1536, 730], [961, 600], [1024, 600], [1100, 700], [844, 390], [375, 667], [360, 640], [350, 550], [320, 568]]) {
    const faults = [];
    const { page, context, seen } = await open('/?ward=S13002976&at=55.8606,-4.2600,15,50,-24', { viewport: { width, height } });
    const layout = () => page.evaluate(() => {
      const element = (selector) => document.querySelector(selector);
      const box = (selector) => element(selector)?.getBoundingClientRect();
      const overlap = (a, b) => Boolean(a && b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      // Every line of a piece of text can be seen where it stands: on screen, and not cut or covered.
      // In a card that is longer than its place, only the part that shows can cover anything.
      const inSight = (part) => {
        const [a, b] = [part.getBoundingClientRect(), (part.closest('.city-notes, .city-panels') ?? part).getBoundingClientRect()];
        return { left: a.left, right: a.right, top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) };
      };
      const seen = (part) => [...part.getClientRects()].every((line) => [line.left + 2, line.right - 2]
        .every((x) => part.contains(document.elementFromPoint(x, (line.top + line.bottom) / 2))));
      const facts = ['.city-legend li', '.city-ward-name', '[data-testid="ward-figure"] strong', '[data-testid="ward-figure"] > span'];
      const card = element('.city-pick');
      // The card may be longer than its place, which then scrolls: its heading and Close button come first.
      const scrolled = card && { left: card.scrollWidth > card.clientWidth + 1, closed: !seen(card.querySelector('button')) || !seen(card.querySelector('h2')) };
      return {
        hidden: facts.filter((selector) => ![...document.querySelectorAll(selector)].every(seen)),
        key: [...document.querySelectorAll('.city-flood-key p')].filter((part) => !seen(part)).map((part) => part.textContent.slice(0, 30)),
        cut: Boolean(scrolled) && (scrolled.left || scrolled.closed),
        cardOver: ['#city-ward', '.city-legend', '.city-years', '.city-menu-button', '.city-brand'].filter((selector) => card && overlap(inSight(card), box(selector))),
      };
    });
    await settle(page);
    const check = (what, { hidden, cut, cardOver }) => {
      if (hidden.length) faults.push(`${what}: ${hidden.join(' and ')} not in sight`);
      if (cut) faults.push(`${what}: card cut off`);
      if (cardOver.length) faults.push(`${what}: card over ${cardOver.join(' and ')}`);
    };
    check('opened', await layout());
    if (!await pickBlock(page)) faults.push('no block picked with floods off');
    await page.locator('.city-pick').getByText('home fires').waitFor();
    check('a card', await layout());
    for (const flood of ['surface-water-medium', 'river-medium', 'coastal-low']) {
      await page.goto(`${origin}/?ward=S13002976&flood=${flood}&at=55.8606,-4.2600,15,50,-24`);
      await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
      await page.getByText('Blue blocks:').waitFor();
      await settle(page);
      const before = await layout();
      check(flood, before);
      if (before.key.length) faults.push(`${flood} key not in sight: ${before.key.join(' | ')}`);
      if (!await pickBlock(page)) faults.push(`${flood} no block picked`);
      await page.locator('.city-pick').getByText('home fires').waitFor();
      check(`${flood} with a card`, await layout());
      if (shots) await page.screenshot({ path: join(shots, `check-key-${flood}-${width}x${height}.png`) });
    }
    report(faults.length === 0, `${width}x${height} the colours, the ward and the flood key are in sight, and an opened card is whole and clear of them`, faults.join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }

  // 15: small screens. The glass leaves the map room, nothing scrolls sideways at 200% and 400% zoom or on a phone,
  // and the menu scrolls as far as the credits. The map fills the screen, so one finger and the wheel move it. Only
  // at 400% zoom is it a block in a page that scrolls, where they have to scroll the page instead.
  if (inPart(3)) for (const [width, height, touch] of [[390, 844, true], [360, 740], [720, 450], [320, 256, true], [721, 900], [768, 1024, true], [844, 390, true], [960, 600]]) {
    const size = `${width}x${height}`;
    const scrolls = width < 560 && height < 480;
    const { page, context, seen } = await open('/?at=55.8606,-4.2600,15,50,-24', { viewport: { width, height }, hasTouch: Boolean(touch) });
    await settle(page);
    const faults = [];
    const glass = await page.evaluate(() => {
      const names = ['.city-drop', '.city-years', '.city-brand', '.city-menu-button', '.maplibregl-ctrl-group', '.city-map-credit'];
      const boxes = names.map((selector) => document.querySelector(selector).getBoundingClientRect());
      const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      let covered = 0;
      let all = 0;
      for (let x = 2; x < innerWidth; x += 4) for (let y = 2; y < innerHeight; y += 4) {
        all += 1;
        covered += boxes.some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) ? 1 : 0;
      }
      return { covered: covered / all, overlaps: names.flatMap((name, at) => names.slice(at + 1).filter((_, next) => over(boxes[at], boxes[at + 1 + next])).map((other) => `${name} and ${other}`)) };
    });
    // The pieces are drops, not boxes, and clear: their boxes may take half of a phone.
    if (glass.covered > 0.55) faults.push(`the glass takes ${(glass.covered * 100).toFixed(0)}% of the first screen`);
    if (glass.overlaps.length) faults.push(`${glass.overlaps.join(', ')} overlap`);
    const box = await page.locator('.city-map canvas').boundingBox();
    // A spot of the map with no glass over it.
    const [x, y] = await page.evaluate((map) => [0.35, 0.3, 0.25, 0.4, 0.45, 0.5, 0.2].flatMap((row) => [0.5, 0.6, 0.4, 0.7].map((column) => [map.x + map.width * column, map.y + map.height * row]))
      .find(([left, top]) => document.elementFromPoint(left, top)?.tagName === 'CANVAS'), box);
    await page.mouse.move(x, y);
    await frames(page);
    const state = () => page.evaluate(() => [window.scrollY, window.cityMap.getZoom()]);
    const before = await state();
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(([was, zoom]) => window.scrollY > was || Math.abs(window.cityMap.getZoom() - zoom) > 0.01, before, { timeout: 10_000, polling: 100 }).catch(() => {});
    await page.waitForTimeout(500);
    const after = await state();
    const wheeled = `scroll ${before[0]} to ${after[0]}, zoom ${before[1].toFixed(2)} to ${after[1].toFixed(2)}`;
    if (scrolls !== after[0] > before[0] || scrolls === Math.abs(after[1] - before[1]) > 0.01) faults.push(`a wheel over the map did not ${scrolls ? 'scroll the page' : 'zoom the map'} (${wheeled})`);
    await page.evaluate(() => scrollTo(0, 0));
    if (touch && scrolls) {
      const held = await heldBy(page);
      if (held) faults.push(`the map holds a finger: ${held}`);
    } else if (touch) {
      const start = await moved(page);
      const client = await context.newCDPSession(page);
      await dragUp(client, x, y);
      await client.detach();
      await page.waitForTimeout(500);
      if (await moved(page) === start) faults.push('one finger does not move the map');
      if (await page.evaluate(() => window.scrollY)) faults.push('one finger on the map scrolled the page');
    }
    await page.goto(`${origin}/?ward=S13002976&flood=river-medium&traffic=live&at=55.8606,-4.2600,15,50,-24`);
    await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    await page.getByText('Blue blocks:').waitFor();
    await menu(page);
    // Every list and note opened, SEPA's limits with their long web address among them.
    await page.evaluate(() => document.querySelectorAll('.city-view details').forEach((item) => { item.open = true; }));
    await page.waitForTimeout(300);
    const wide = await sideways(page);
    if (wide > 0) faults.push(`scrolls sideways by ${wide}px`);
    if (shots) await page.screenshot({ path: join(shots, `check-phone-${size}.png`) });
    const below = await reachCredits(page);
    if (below > 0) faults.push(`the wheel left the end of the credits ${below}px below the menu`);
    let unswiped = false;
    let dragged = false;
    if (touch) {
      // Where neither simulated finger moves any page at all they say nothing about this one.
      const finger = await workingFinger(context, Math.round(width / 2), Math.round(height / 3));
      unswiped = !finger;
      dragged = finger === dragUp;
      const swiped = finger ? await reachCredits(page, finger) : 0;
      if (swiped > 0) faults.push(`a finger left the end of the credits ${swiped}px below the menu, though it scrolls a bare page`);
    }
    report(faults.length === 0, `${size} the glass leaves the map room, nothing scrolls sideways, the map ${scrolls ? 'lets the page scroll' : 'takes the wheel and one finger'} and the menu reaches the credits`,
      [...faults, ...(dragged ? ['swiped with separate touch events, as the scroll gesture moves no page on this machine'] : []),
        ...(unswiped ? ['no simulated finger moves any page on this machine, so the menu was not swiped'] : [])].join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(3)) {
    // The wide layout keeps the wheel for the map.
    const { page, context } = await open('/?at=55.8606,-4.2600,15,50,-24');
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
    // A place moves the camera on a small screen too, says so, and uncovers the map.
    const { page, context } = await open('/?at=55.8606,-4.2600,15,50,-24', { viewport: PHONE });
    await settle(page);
    const start = await moved(page);
    await page.evaluate(recordAnnouncements);
    await menu(page);
    await page.getByRole('button', { name: 'The Clyde' }).click();
    const closed = await page.locator('.city-menu').isHidden();
    await arrive(page);
    report(closed && await moved(page) !== start && await announced(page) === 'Moved the map to The Clyde.',
      '390x844 a place closes the menu, moves the map and is announced');
    await context.close();
  }
  // 15b: a ward that is chosen is framed clear of the glass.
  if (inPart(1)) for (const viewport of [DESKTOP, PHONE, { width: 844, height: 390 }]) {
    const { page, context } = await open(CENTRE, { viewport });
    const covered = [];
    for (const id of ['S13002975', 'S13002967', 'S13002971']) {
      await page.getByLabel('Ward', { exact: true }).selectOption(id);
      await arrive(page);
      const { geometry } = wards.features.find(({ properties }) => properties.ward_id === id);
      const outline = (geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat()).flat();
      const share = await page.evaluate((points) => points.filter((point) => {
        const { x, y } = window.cityMap.project(point);
        return document.elementFromPoint(x, y)?.tagName !== 'CANVAS';
      }).length / points.length, outline);
      if (share > 0.15) covered.push(`${id} ${(share * 100).toFixed(0)}%`);
    }
    report(covered.length === 0, `${viewport.width}x${viewport.height} a chosen ward is framed clear of the glass`, covered.join(', '));
    await context.close();
  }

  // 16: layout faults found in the first pass. The line under the years stays inside its piece, an open ward list never
  // shrinks the map, and every stop of the keyboard, with the menu closed and open, shows its whole ring on screen.
  if (inPart(4)) for (const [width, height] of [[1440, 900], [1366, 650], [961, 600], [768, 1024], [844, 390], [390, 844], [320, 568]]) {
    const size = `${width}x${height}`;
    const { page, context, seen } = await open('/?ward=S13002976&flood=river-medium&traffic=live', { viewport: { width, height } });
    await settle(page);
    const faults = [];
    const heightOfMap = () => page.locator('.city-stage').evaluate((node) => node.getBoundingClientRect().height);
    const mapHeight = await heightOfMap();
    await page.evaluate(() => { document.querySelector('.city-wards').closest('details').open = true; });
    await page.waitForTimeout(300);
    if (Math.abs(await heightOfMap() - mapHeight) > 1) faults.push(`opening the ward table changed the map height from ${mapHeight}`);
    // Tab from the top of the page through every stop.
    const walk = async (when) => {
      const names = [];
      for (let stop = 0; stop < 160; stop += 1) {
        await page.keyboard.press('Tab');
        const ring = await focusRing(page);
        if (!ring) break;
        if (names.length > 3 && names[0] === ring.name) break;
        names.push(ring.name);
        const fault = (text) => faults.push(`${ring.name}, menu ${when}: ${text}`);
        if (!ring.drawn) fault('no focus ring');
        if (ring.clippedBy.length) fault(`ring clipped by ${ring.clippedBy.join(', ')}`);
        if (ring.moved) fault('scrolled a frame that hides its overflow');
        if (!ring.onScreen) fault('focus left the screen');
      }
      return names;
    };
    const closed = await walk('closed');
    const order = ['Skip the map', 'Map of Glasgow and the UK', 'Zoom in', 'Ward', 'Financial year', 'Menu'].map((name) => closed.indexOf(name));
    if (order.some((at, i) => at < 0 || (i && at < order[i - 1]))) faults.push(`unexpected order with the menu closed: ${closed.join(' | ')}`);
    if (closed.includes('All 23 wards')) faults.push('the closed menu can be reached');
    await menu(page);
    const button = page.locator('.city-menu-button');
    await button.focus();
    if (await page.locator('.city-panels').evaluate((sheet) => sheet.scrollHeight > sheet.clientHeight + 1)) faults.push('the sheet around the menu can be scrolled by a focus, which hides its heading and any card');
    const opened = await walk('open');
    if (!['City centre', 'Night mode', 'All 23 wards'].every((name) => opened.includes(name))) faults.push(`the open menu lacks a stop: ${opened.slice(0, 12).join(' | ')}`);
    if (width <= 960 && opened.includes('Map of Glasgow and the UK')) faults.push('the map can be reached behind the open menu');
    await button.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    if (await button.getAttribute('aria-expanded') === 'true' || !await button.evaluate((node) => node === document.activeElement)) faults.push('Escape does not close the menu and return to its button');
    for (const year of ['16', '18']) {
      await slider(page).fill(year);
      const apart = await page.evaluate(() => {
        const [note, play, piece] = ['.city-axis > span:last-child', '.city-play', '.city-years'].map((selector) => document.querySelector(selector).getBoundingClientRect());
        return (note.left >= play.right || note.top >= play.bottom) && note.right <= piece.right && note.bottom <= piece.bottom;
      });
      if (!apart) faults.push('the line under the years runs into the Play button or out of its piece');
      // The lens glides to the year.
      const lens = await page.waitForFunction(() => {
        const [glass, bar, piece] = ['.city-lens', '.city-bar-on', '.city-years'].map((selector) => document.querySelector(selector).getBoundingClientRect());
        return glass.left <= bar.left && glass.right >= bar.right && glass.top < piece.top && glass.bottom >= bar.bottom;
      }, null, { timeout: SLOW_MS }).then(() => true, () => false);
      if (!lens) faults.push('the lens does not stand over the chosen year');
    }
    report(faults.length === 0, `${size} the line under the years fits, the open ward list keeps the map height, ${closed.length} and ${opened.length} keyboard stops show a whole ring`, [...new Set(faults)].slice(0, 4).join('; '));
    quiet.push(...seen.errors);
    await context.close();
  }

  /** 16a: away from Glasgow the menu holds many more places to fly to: two rows of buttons and a list of every city, all whole inside it. */
  if (inPart(4)) for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    const { page, context, seen } = await open('/?place=E08000035', { viewport: { width, height } });
    await menu(page);
    const { count, listed, cut } = await page.locator('.city-places').evaluate((group) => {
      const list = document.querySelector('#city-all-cities');
      const edge = group.closest('.city-panels-scroll').getBoundingClientRect();
      const buttons = [...group.children, list].map((node) => ({ name: node === list ? 'All cities' : node.innerText, box: node.getBoundingClientRect() }));
      return { count: buttons.length, listed: list.options.length,
        cut: buttons.filter(({ box }) => box.left - 5 < edge.left || box.right + 5 > edge.right || box.height < 44).map(({ name }) => name) };
    });
    report(count === 7 && listed > 30 && cut.length === 0, `${width}x${height} the places to fly to lie whole inside the menu, with ${listed} in the list`, cut.join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  /**
   * 16b: a link to a council opens on its small areas, one of them can be picked, and from high up the councils show.
   * Going back to Glasgow brings the wards back. The shapes pass the Content Security Policy.
   */
  if (inPart(4)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/?place=E08000035', { viewport });
    const number = page.getByTestId('uk-figure');
    const drawn = (layer) => page.waitForFunction((id) => window.cityMap.getLayer(id) && !window.cityMap.isMoving()
      && window.cityMap.queryRenderedFeatures({ layers: [id] }).length, layer);
    await page.waitForFunction(() => window.cityMap.getCenter().lat < 54);
    await arrive(page);
    await drawn('uk-area');
    const council = await number.textContent();
    await page.waitForFunction((point) => window.cityMap.queryRenderedFeatures(point, { layers: ['uk-area'] }).length, [viewport.width * 0.6, viewport.height * 0.3]);
    await page.mouse.click(viewport.width * 0.6, viewport.height * 0.3);
    await page.waitForFunction(() => /[?&]place=E\d{8}\.E\d{8}/.test(window.location.search));
    const area = await number.textContent();
    report(/% of its areas/.test(council) && /^\d+ out of 100 in England$/.test(area), `${size} a council's link opens on it, and a small area can be picked`, `${council} | ${area}`);
    if (shots) await page.screenshot({ path: join(shots, `check-uk-area-${size}.png`) });
    const commercial = page.getByRole('button', { name: 'Commercial buildings' });
    await commercial.click();
    await page.waitForTimeout(500);
    const [chosen, ink] = await commercial.evaluate((button) => {
      const pressed = getComputedStyle(button).backgroundColor;
      button.style.background = 'var(--city-ink)';
      button.style.transition = 'none';
      return [pressed, getComputedStyle(button).backgroundColor];
    });
    report(chosen === ink, `${size} the chosen score stays readable while the pointer rests on it`, `its glass is ${chosen}, chosen buttons have ${ink}`);
    await fly(page, 'UK');
    await arrive(page);
    await drawn('uk-council');
    const pieces = await page.evaluate(() => ['.city-drop', '.uk-strip'].map((selector) => document.querySelector(selector).getBoundingClientRect())
      .every((box) => box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight));
    report(pieces, `${size} the pieces stay on the screen with the whole UK in view`);
    if (shots) await page.screenshot({ path: join(shots, `check-uk-${size}.png`) });
    await fly(page, 'Glasgow');
    await arrive(page);
    await page.waitForSelector('[data-testid="ward-figure"]');
    report(await page.evaluate(() => !window.cityMap.getPaintProperty('uk-area', 'fill-opacity') && Boolean(window.cityMap.getLayer('buildings'))), `${size} back over Glasgow the wards and blocks show again`);
    quiet.push(...seen.errors);
    await context.close();
  }

  /**
   * 16c: shop points start switched off. Switched on, they change the commercial score of a picked area, which the page
   * splits into the model's part and the reader's, and the map's colours. Each slider is large enough for a finger.
   */
  if (inPart(4)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open(`/?place=${SHOP_AREA}&risk=buildings`, { viewport, hasTouch: viewport === PHONE });
    const colours = () => page.evaluate(() => JSON.stringify(window.cityMap.getPaintProperty('uk-area', 'fill-color')));
    const words = page.locator('.uk-words');
    const number = page.getByTestId('uk-figure');
    await words.getByText('expected in').waitFor();
    await page.waitForFunction(() => window.cityMap.getLayer('uk-area'));
    const [alone, plain, before] = [await number.textContent(), await words.textContent(), await colours()];
    await menu(page);
    await page.getByText('Shop points', { exact: true }).click();
    const count = page.getByLabel('Count shops in the score');
    const off = !await count.isChecked() && !/shop points/.test(plain) && !before.includes('shops_');
    await count.check();
    const sliders = page.locator('.uk-points input[type=range]');
    await sliders.first().waitFor();
    const heights = await sliders.evaluateAll((inputs) => inputs.map((input) => Math.round(input.getBoundingClientRect().height)));
    for (const slot of await sliders.all()) await slot.fill('5');
    await page.waitForFunction(() => new URLSearchParams(window.location.search).get('points') === '5,5,5,5');
    const [, score, model, extra] = (await words.textContent()).match(/(\d+) = model (\d+), your shop points \+(\d+)/)?.map(Number) ?? [];
    const after = await colours();
    if (shots) await page.screenshot({ path: join(shots, `check-shop-points-${size}.png`) });
    await count.uncheck();
    await page.waitForFunction(() => !new URLSearchParams(window.location.search).has('points'));
    const back = await number.textContent() === alone && await colours() === before;
    report(off && extra > 0 && extra <= 15 && score === Math.min(100, model + extra) && alone.startsWith(`${model} `) && after.includes('shops_') && back,
      `${size} shop points start off, add to the model's score where shops are, and go again`, `${alone} | ${score} = ${model} + ${extra} | off ${off}, back ${back}`);
    report(heights.length === 4 && heights.every((height) => height >= 44), `${size} the four sliders are 44 pixels high or more`, heights.join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  /**
   * 16e: the years ahead repaint the areas and change the figure, each choice is large enough for a finger, the strip and
   * the drop stay apart and inside the window, and the chart opens. "This year" brings the scores back.
   */
  if (inPart(2)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/?at=53.7950,-1.7600,11,0,0', { viewport, hasTouch: viewport === PHONE });
    const colours = () => page.evaluate(() => JSON.stringify(window.cityMap.getPaintProperty('uk-area', 'fill-color')));
    const number = page.getByTestId('uk-figure');
    const choices = page.getByRole('group', { name: 'Years ahead' }).getByRole('button');
    await choices.first().waitFor();
    await page.waitForFunction(() => window.cityMap.getLayer('uk-area'));
    const before = await colours();
    const figures = [];
    for (const years of [5, 20]) {
      await page.getByRole('button', { name: `${years} years ahead`, exact: true }).click();
      await page.waitForFunction((chance) => JSON.stringify(window.cityMap.getPaintProperty('uk-area', 'fill-color')).includes(chance), `homes_ahead_${years}`);
      await page.waitForFunction((chance) => window.cityMap.queryRenderedFeatures({ layers: ['uk-area'] }).some(({ properties }) => properties[chance] >= 0), `homes_ahead_${years}`);
      figures.push((await number.textContent()).trim());
    }
    const boxes = await choices.evaluateAll((all) => all.map((button) => button.getBoundingClientRect()).map(({ width, height }) => Math.min(width, height)));
    const apart = await page.evaluate(() => {
      const [drop, strip] = ['.city-drop', '.uk-strip'].map((selector) => document.querySelector(selector).getBoundingClientRect());
      return drop.top >= 0 && strip.right <= innerWidth && strip.bottom <= innerHeight && (strip.left >= drop.right || strip.top >= drop.bottom);
    });
    if (shots) await page.screenshot({ path: join(shots, `check-years-ahead-${size}.png`) });
    await page.getByRole('button', { name: 'This year', exact: true }).click();
    await page.waitForFunction((old) => JSON.stringify(window.cityMap.getPaintProperty('uk-area', 'fill-color')) === old, before);
    await menu(page);
    await page.getByText('The next 20 years in Bradford').click();
    const chart = await page.getByTestId('uk-ahead-year').textContent();
    report(/2031\/32$/.test(figures[0]) && /2046\/47$/.test(figures[1]) && /^2046\/47: .* likely/.test(chart), `${size} the map looks 5 and 20 years ahead, and back`, `${figures.join(' | ')} | ${chart}`);
    report(apart && boxes.length === 5 && boxes.every((side) => side >= 44), `${size} the years ahead fit the window, each 44 pixels or more`, boxes.map(Math.round).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  /**
   * 16d: London's listed buildings have the colour of their level on the street map's own building, up to its roof, for
   * the commercial score only. Outside London no building has one.
   */
  if (inPart(4)) {
    const listed = () => page.evaluate(() => (window.cityMap.getLayer('uk-levels')
      ? window.cityMap.queryRenderedFeatures({ layers: ['uk-levels'] }).map(({ properties }) => [properties.level, properties.height]) : []));
    const { page, context, seen } = await open(`/?at=${LISTED_BUILDING},16,50,0&risk=buildings`, { streetTile: STREET_TILE });
    await page.waitForFunction(() => window.cityMap.getLayer('uk-levels') && window.cityMap.queryRenderedFeatures({ layers: ['uk-levels'] }).length);
    await settle(page);
    const [coloured, key] = [await listed(), await page.locator('.uk-levels').textContent()];
    const withLevels = await page.locator('.city-map canvas').screenshot();
    if (shots) await page.screenshot({ path: join(shots, 'check-london-levels.png') });
    await page.evaluate(() => window.cityMap.setLayoutProperty('uk-levels', 'visibility', 'none'));
    await settle(page);
    const share = await changed(page, withLevels, await page.locator('.city-map canvas').screenshot());
    await page.getByRole('button', { name: 'Homes' }).click();
    await page.waitForFunction(() => !window.cityMap.getLayer('uk-levels'));
    const homes = await page.locator('.uk-levels').count();
    report(coloured.length > 0 && coloured.every(([level, height]) => level === 2 && height > 30) && /Highest\s*High\s*Raised/.test(key) && homes === 0 && share > 0.005,
      'a listed London building has the colour of its level up to its roof, for commercial buildings only', `${JSON.stringify(coloured)}, ${key}, ${(share * 100).toFixed(1)}% of pixels differ`);
    quiet.push(...seen.errors);
    await context.close();
    const away = await open(`/?at=${STUB_BUILDING},16,50,0&risk=buildings`, { streetTile: STREET_TILE });
    await away.page.waitForFunction(() => window.cityMap.getLayer('uk-buildings') && window.cityMap.queryRenderedFeatures({ layers: ['uk-buildings'] }).length);
    await away.page.waitForTimeout(1_000);
    report(await away.page.evaluate(() => !window.cityMap.getLayer('uk-levels')) && await away.page.locator('.uk-levels').count() === 0, 'a building outside London has no level');
    quiet.push(...away.seen.errors);
    await away.context.close();
  }

  /** 16e: on a phone the tall cards push the whole city up, and the page must still be about Glasgow. */
  if (inPart(4)) for (const shows of ['traffic=1&people=1', 'reach=now-first', 'reach=now-first&traffic=1&people=1', 'traffic=1&people=1&at=55.7517,-4.2321,9.49,0,0']) {
    const { page, context, seen } = await open(`/?${shows}`, { viewport: PHONE });
    await settle(page);
    const about = await page.evaluate(() => [Boolean(document.querySelector('.uk-facts')), Boolean(document.querySelector('[data-testid="ward-figure"], .reach-strip'))]);
    report(!about[0] && about[1], `a phone that opens on the whole city with ${shows} shows Glasgow's own card`);
    quiet.push(...seen.errors);
    await context.close();
  }

  // 17: "Load new readings" keeps keyboard focus and the readings while it loads.
  if (inPart(4)) {
    const { page, context, seen } = await open('/?traffic=live');
    await menu(page);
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
    const { page, context, seen } = await open('/?ward=S13002976&flood=river-medium&at=55.8575,-4.2650,14.5,0,0', { block: tiles });
    // Said on the map too, with the menu closed.
    const told = await page.getByText('Some flood areas could not load').waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await menu(page);
    const retry = page.getByRole('button', { name: 'Retry the flood tiles' });
    const shown = await retry.waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await context.unroute(tiles);
    if (shown) await retry.click();
    await page.waitForFunction(() => !document.body.textContent.includes('flood extent tiles could not load'), undefined, { timeout: 60_000 }).catch(() => {});
    await settle(page);
    const drawn = await page.evaluate(() => (window.cityMap.getLayer('flood-extent') ? window.cityMap.queryRenderedFeatures({ layers: ['flood-extent'] }).length : 0));
    const gone = !(await page.getByText(/flood extent tiles could not load/).count());
    report(told && shown && gone && drawn > 0, 'failed flood tiles are named on the map and offer Retry; after it the notice clears and the extent is drawn', `told ${told}, retry ${shown}, notice gone ${gone}, ${drawn} features`);
    seen.bad.length = 0;
    await context.close();
  }

  // 19: relief from the terrain tiles, with the ground itself at exaggeration 1, and the height lines, in
  // light and Night mode.
  if (inPart(5)) {
    const { page, context, seen } = await open('/?at=55.8600,-4.1900,12.2,55,10');
    for (const night of [false, true]) {
      await setNight(page, night);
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
      report(state.layer === 'hillshade' && state.terrain?.exaggeration === 1 && share > 0.01,
        `${night ? 'Night' : 'day'} the hills show as relief and the terrain stays at exaggeration 1`, `${(share * 100).toFixed(1)}% of pixels differ`);
      // The help and the credits name the height lines, so they must be on the map too.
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

  /**
   * 20: ward text and credits. Every ward's list of high blocks matches its file, a block can be
   * shown on the map, and the credits name every layer with a source, licence and date. No file is missing.
   */
  if (inPart(5)) {
    const { page, context, seen } = await open(CENTRE);
    await menu(page);
    await page.getByText('High buildings in this ward').click();
    const wrong = [];
    for (const { properties: { ward_id: id, ward_name: name } } of wards.features) {
      const text = readData(`wards/${id}.json`);
      await page.getByLabel('Ward', { exact: true }).selectOption(id);
      /** Above 18 m, as in BlocksPanel.jsx. */
      const want = text.blocks.tallest.filter((uid) => text.block_details[uid].height > 18);
      await page.waitForFunction(({ uids }) => {
        const items = [...document.querySelectorAll('.city-blocks li')];
        return items.length === uids.length && uids.every((uid, at) => items[at].textContent.endsWith(`: ${uid}`));
      }, { uids: want }).catch(async () => {
        // What the page shows instead: a lost choice names another ward, and a failed request its error.
        const chosen = await page.getByLabel('Ward', { exact: true }).inputValue();
        const linked = new URL(page.url()).searchParams.get('ward');
        const shown = (await page.locator('.city-blocks').innerText()).replace(/\s+/g, ' ').slice(-300);
        wrong.push(`${name} (${id}) list differs from its file: ward ${chosen} chosen, ${linked} in the link, panel ends "${shown}"`);
      });
      if (want.length && text.streets.included === false && !(await page.locator('.city-blocks').getByText(text.streets.reason, { exact: false }).count())) wrong.push(`${name} does not say why street names are missing`);
    }
    report(wrong.length === 0, 'all 23 wards show their high blocks and the reason for missing street names from the ward text files', wrong.slice(0, 3).join('; '));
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
    await quietPage.goto(origin + CENTRE);
    await quietPage.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    await menu(quietPage);
    await quietPage.getByRole('button', { name: 'City centre' }).click();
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
    const { page, context, seen } = await open(CENTRE);
    await page.waitForFunction(() => window.cityMap.getLayer('signs'));
    const keepStill = () => { window.cityMap.panBy = () => window.cityMap; };
    await page.evaluate(keepStill);
    await settle(page);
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
      // The card of the view before lies over the map, and would be in the picture.
      const old = page.locator('.city-pick').getByRole('button', { name: 'Close' });
      if (await old.count()) await old.click();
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
        const uid = await card.count() ? uidOf(await card.textContent()) : null;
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
    const { page, context, seen } = await open('/');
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
    report(!away.includes(start) && await moved(page) === start && search === '', 'Back to the page as it opened returns to the opening camera', search);
    quiet.push(...seen.errors);
    await context.close();
  }
  if (inPart(4)) {
    // An entry with a camera and no ward shows that camera again, as its link does.
    const { page, context, seen } = await open('/?at=55.87000,-4.30000,14.00,45,10');
    const start = await moved(page);
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002975');
    await arrive(page);
    const away = await moved(page);
    await page.goBack();
    await arrive(page);
    const { search } = new URL(page.url());
    report(away !== start && await moved(page) === start && search === '?at=55.87000,-4.30000,14.00,45,10', 'Back to an entry with a camera and no ward returns to that camera', search);
    quiet.push(...seen.errors);
    await context.close();
  }

  if (inPart(4)) {
    // The default ward chosen in the table is an entry of its own, even if another is chosen during the flight to it.
    const link = '?at=55.84685,-4.21638,14.00,45,0';
    const { page, context, seen } = await open(`/${link}`);
    const start = await moved(page);
    await menu(page);
    await page.getByText('All 23 wards').click();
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
    await page.goto(`${origin}/?ward=S13002976`);
    await page.waitForSelector('.city-map[data-map-state="ready"]', { timeout: 90_000 });
    const framed = await moved(page);
    report(shown === framed && chosen === 'S13002976' && said === 'Showing Anderston/City/Yorkhill on the map.' && first,
      'Back to the default ward chosen in the table frames and names it, and Back again returns to the link', `${shown}, link ${framed}, ${said}`);
    quiet.push(...seen.errors);
    await context.close();
  }

  // 14: links from before there was one map still open the ward that they name.
  if (inPart(1)) for (const link of ['/?view=map&ward=S13002975&fy=2&source=model&panel=ranking', '/?view=3d&ward=S13002975']) {
    const { page, context, seen } = await open(link);
    const opened = await page.getByLabel('Ward', { exact: true }).inputValue();
    await page.getByLabel('Ward', { exact: true }).selectOption('S13002967');
    await arrive(page);
    const { searchParams } = new URL(page.url());
    const left = ['view', 'fy', 'source', 'panel'].filter((name) => searchParams.has(name));
    report(opened === 'S13002975' && searchParams.get('ward') === 'S13002967' && left.length === 0, `${link} opens its ward on the map`, `${opened}, left over: ${left.join(', ') || 'nothing'}`);
    quiet.push(...seen.errors);
    await context.close();
  }

  if (inPart(1)) for (const viewport of [DESKTOP, PHONE]) {
    const size = `${viewport.width}x${viewport.height}`;
    const { page, context, seen } = await open('/', { viewport });
    const camera = () => page.evaluate(() => [window.cityMap.getZoom(), window.cityMap.getPitch()]);
    const start = await camera();
    const box = await page.locator('.city-map canvas').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.45);
    const path = [];
    // The wheel turns until the zoom is reached, or has long stopped answering.
    const wheel = async (delta, there) => {
      for (let turn = 0; turn < 80 && !there((await camera())[0]); turn += 1) {
        await page.mouse.wheel(0, delta);
        await page.waitForTimeout(150);
        path.push(await camera());
      }
      await arrive(page);
      return camera();
    };
    const near = await wheel(-240, (zoom) => zoom > 15);
    const inward = path.splice(0);
    const far = await wheel(240, (zoom) => zoom < start[0] + 0.3);
    const smooth = [inward, path].every((steps) => steps.every(([zoom, pitch], at) => !at || Math.abs(pitch - steps[at - 1][1]) <= 45 * Math.abs(zoom - steps[at - 1][0]) + 1));
    const flat = [...inward, ...path].filter(([zoom]) => zoom < 12).every(([, pitch]) => pitch < 0.5);
    report(start[1] === 0 && near[1] > 55 && far[1] < 0.5 && flat && smooth, `${size} the map is flat from high up, tilts with the zoom and is flat again further out`,
      [start, near, far].map(([zoom, pitch]) => `${pitch.toFixed(0)} degrees at zoom ${zoom.toFixed(1)}`).join(', '));
    quiet.push(...seen.errors);
    await context.close();
  }

  report(quiet.length === 0, 'no CSP violation, console error or uncaught page error with traffic off', quiet.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `${failures.length} check(s) failed` : 'Map check passed');
exit(failures.length ? 1 : 0);
