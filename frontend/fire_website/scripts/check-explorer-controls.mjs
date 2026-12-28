import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const api = process.env.FIRE_SIGHT_BACKEND_URL ?? 'http://localhost:18692';
const origin = process.env.FIRE_SIGHT_FRONTEND_URL ?? 'http://localhost:15692';
const screenshots = process.env.FIRE_SIGHT_BROWSER_SCREENSHOTS;
const playwrightModule = process.env.FIRE_SIGHT_PLAYWRIGHT_MODULE;
const { chromium, devices } = await import(playwrightModule ? pathToFileURL(resolve(playwrightModule)) : 'playwright');
const viewport = { width: 375, height: 812 };

async function centerHit(locator) {
  await locator.waitFor({ state: 'visible' });
  await locator.page().waitForFunction((node) => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return node.contains(hit);
  }, await locator.elementHandle());
}
async function target(locator, min = 24) {
  const size = await locator.boundingBox();
  assert(size && size.width + .01 >= min && size.height + .01 >= min,
    JSON.stringify({ size, min, element: await locator.evaluate((node) => node.outerHTML) }));
}
async function displayedControls(page, selector) {
  const undersized = await page.locator(selector).evaluateAll((nodes) => nodes.flatMap((node) => {
    const { width, height } = node.getBoundingClientRect();
    if (!width || !height || getComputedStyle(node).visibility === 'hidden') return [];
    return width + .01 < 24 || height + .01 < 24
      ? [{ name: node.getAttribute('aria-label') ?? node.textContent, width, height }]
      : [];
  }));
  assert.deepEqual(undersized, []);
}
async function visibleMarker(page, selector) {
  const markers = page.locator(selector);
  await markers.first().waitFor();
  for (const marker of await markers.all()) {
    if (await marker.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })) return marker;
  }
  throw new Error('No hit-testable marker for ' + selector);
}

/** Fails the first request that matches, and lets the ones after it through. */
async function failOnce(page, url) {
  let failed = false;
  await page.route(url, (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.fulfill({ status: 503, json: { detail: 'Test service unavailable' } });
  });
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const errors = [];
const watch = (page) => {
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => errors.push(error.message));
};

/** The first page: every control is big enough and clear of the others, at each width. */
async function checkOverview() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page);
  await page.goto(origin + '/');
  await page.locator('.overview-model path[role="button"]').first().waitFor();
  for (const size of [{ width: 1440, height: 900 }, { width: 1100, height: 700 }, { width: 820, height: 1180 }, viewport, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    for (const control of [
      page.getByRole('button', { name: 'Menu' }),
      page.getByRole('link', { name: 'Open Glasgow in 3D' }),
      page.getByRole('button', { name: 'Explore the ward map' }),
      ...await page.locator('.overview-top li button').all(),
    ]) {
      await control.scrollIntoViewIfNeeded();
      await centerHit(control);
      await target(control, 44);
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scrolling at ' + size.width);
    // Each ward can be pressed somewhere: no glass and no taller ward hides it whole.
    const hidden = await page.locator('.overview-model path[role="button"]').evaluateAll((wards) => {
      window.scrollTo(0, 0);
      return wards.filter((ward) => {
        const box = ward.getBoundingClientRect();
        for (let x = 1; x < 16; x += 1) {
          for (let y = 1; y < 16; y += 1) {
            if (document.elementFromPoint(box.x + box.width * x / 16, box.y + box.height * y / 16) === ward) return false;
          }
        }
        return true;
      }).map((ward) => ward.getAttribute('aria-label'));
    });
    assert.deepEqual(hidden, [], 'hidden wards at ' + size.width);
  }
  await page.close();
}

async function checkPhone() {
  const page = await browser.newPage({
    ...devices['Pixel 5'], viewport, colorScheme: 'light', locale: 'en-US', timezoneId: 'America/New_York', ignoreHTTPSErrors: true,
  });
  watch(page);
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (event) => window.violations.push(event.violatedDirective));
  });
  const wardRows = (await (await page.request.get(api + '/api/strategic/wards.geojson?source=model')).json()).features;
  const pin = wardRows.at(-1).properties.ward_id;
  await failOnce(page, '**/api/premises?*');
  await failOnce(page, api + '/api/status');
  await failOnce(page, api + '/api/strategic/wards.geojson?source=mock');
  await page.route('**/styles/liberty', (route) => route.abort('failed'));
  await page.goto(origin + '/?view=map&source=model&fy=2&layers=events,premises,forecast&pin=' + pin);

  const menu = page.getByRole('button', { name: 'Menu' });
  const notes = page.locator('.city-notes');
  const premisesNotice = notes.getByRole('alert').filter({ hasText: 'Could not load sample premises' });
  const premisesRetry = premisesNotice.getByRole('button', { name: 'Retry' });
  const forecastRetry = notes.getByText('Couldn’t reach the forecast service').getByRole('button', { name: 'Retry' });
  const wardRetry = page.getByRole('button', { name: 'Retry wards' });
  const streetsRetry = page.getByRole('button', { name: 'Retry street map' });
  const useBoundaries = page.getByRole('button', { name: 'Use ward boundaries only' });
  const streetCredit = page.getByRole('link', { name: 'OpenFreeMap', exact: true });
  // Everything has failed at once: the drop holds every notice, and each can be reached.
  for (const action of [forecastRetry, wardRetry, premisesRetry, streetsRetry, useBoundaries]) {
    await action.scrollIntoViewIfNeeded();
    await centerHit(action);
    await target(action);
  }
  await centerHit(streetCredit);
  if (screenshots) await page.screenshot({ path: join(screenshots, 'recovery-375.png') });
  await forecastRetry.tap();
  await forecastRetry.waitFor({ state: 'hidden' });
  await wardRetry.waitFor({ state: 'hidden' });
  const ward = page.getByRole('combobox', { name: 'Ward' });
  await ward.selectOption({ label: 'Anderston/City/Yorkhill' });
  await page.getByText(/^Anderston\/City\/Yorkhill, \d+ dwelling fires forecast for FY 2027\/28\.$/).waitFor({ state: 'attached' });
  await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
  assert.equal(await ward.inputValue(), '');
  await premisesRetry.tap();
  await premisesNotice.waitFor({ state: 'hidden' });

  // With the street map notice still up, a popup opens clear of the glass, on the shortest phones too.
  const popup = page.locator('.map-point-popup');
  const closePopup = popup.getByRole('button', { name: 'Close popup' });
  const premise = page.locator('.premises-marker-icon-root').first();
  for (const size of [{ width: 320, height: 568 }, { width: 375, height: 553 }, { width: 360, height: 560 }]) {
    await page.setViewportSize(size);
    await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
    await premise.focus();
    await premise.press('Enter');
    await centerHit(popup.getByRole('heading', { level: 3 }));
    await centerHit(closePopup);
    await closePopup.tap();
    await popup.waitFor({ state: 'detached' });
  }
  await page.setViewportSize(viewport);
  await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
  await useBoundaries.tap();
  await page.waitForFunction(() => document.activeElement?.classList.contains('city-menu-button'));
  await streetsRetry.waitFor({ state: 'hidden' });

  const timeline = page.getByRole('slider', { name: 'Forecast timeline' });
  const primary = [
    page.getByRole('link', { name: 'Fire Sight overview' }),
    menu,
    ward,
    timeline,
    ...['Zoom in', 'Zoom out', 'Show all Glasgow'].map((name) => page.getByRole('button', { name })),
  ];
  for (const control of primary) await target(control, 44);

  // The menu covers the map, holds everything else, and gives the focus back.
  await menu.tap();
  const sheet = page.getByRole('complementary', { name: 'Map details' });
  for (const name of ['Ward', 'Ranking', 'Layers']) {
    await sheet.getByRole('tab', { name }).tap();
    await displayedControls(page, '.city-panels :is(button, a, summary, input)');
  }
  await target(sheet.getByRole('tab', { name: 'Layers' }), 44);
  const credit = sheet.getByRole('link', { name: 'Office for National Statistics' });
  await credit.scrollIntoViewIfNeeded();
  await centerHit(credit);
  const night = sheet.getByRole('checkbox', { name: 'Night mode' });
  await night.check();
  await page.getByRole('button', { name: 'Close' }).tap();
  await page.waitForFunction(() => document.activeElement?.classList.contains('city-menu-button'));
  for (const control of primary) await target(control, 44);
  await menu.tap();
  await night.uncheck();
  await page.getByRole('button', { name: 'Close' }).tap();

  const eventMarker = await visibleMarker(page, '.event-marker-icon-root');
  await target(eventMarker);
  await eventMarker.tap();
  const eventDate = await popup.getByText('Date', { exact: true }).locator('..').locator('strong').textContent();
  assert.match(eventDate, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  await target(closePopup);
  await closePopup.tap();
  // The closed popup fades out, so wait for it to go before another one opens.
  await popup.waitFor({ state: 'detached' });

  await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
  const premiseLabel = await premise.getAttribute('title');
  await target(premise);
  await premise.focus();
  await premise.press('Enter');
  const wardLink = popup.getByRole('button', { name: /^View / });
  await wardLink.waitFor();
  await target(wardLink, 44);
  await displayedControls(page, '.map-point-popup button, .map-point-popup a');
  await centerHit(wardLink);
  const scrolling = await popup.evaluate((root) => [...root.querySelectorAll('*')]
    .filter((node) => ['auto', 'scroll'].includes(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight).length);
  assert(scrolling <= 1);
  await centerHit(popup.getByRole('heading', { level: 3 }));
  if (screenshots) await page.screenshot({ path: join(screenshots, 'premise-375.png') });
  const wardName = (await wardLink.textContent()).slice(5);
  await wardLink.tap();
  await popup.waitFor({ state: 'hidden' });
  const wardId = wardRows.find((row) => row.properties.ward_name === wardName).properties.ward_id;
  await page.waitForFunction((id) => document.getElementById('city-ward').value === id, wardId);
  await page.waitForFunction((title) => document.activeElement?.title === title, premiseLabel);
  const chosen = new URL(page.url()).searchParams;
  assert.deepEqual([chosen.get('ward'), chosen.get('pin'), chosen.get('fy')], [wardId, pin, '2']);
  for (const layer of ['events', 'premises', 'forecast', 'boundaries']) assert(chosen.get('layers').includes(layer));

  await timeline.press('ArrowRight');
  assert.match(await timeline.getAttribute('aria-valuetext'), /FY 2028\/29/);
  assert.equal(new URL(page.url()).searchParams.get('ward'), wardId);

  const wardUrl = page.url();
  await premise.focus();
  await premise.press('Enter');
  await wardLink.focus();
  await wardLink.press('Escape');
  await popup.waitFor({ state: 'hidden' });
  assert.equal(page.url(), wardUrl);
  await page.waitForFunction((title) => document.activeElement?.title === title, premiseLabel);
  assert.deepEqual(await page.evaluate(() => window.violations), []);
  return { eventDate, wardName };
}

/** On a wide screen, neither the other markers nor the page's glass may cover a popup. */
async function checkWide() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page);
  await page.route('**/styles/liberty', (route) => route.abort('failed'));
  await page.goto(origin + '/?view=map&source=model&layers=events,premises,boundaries');
  await page.getByRole('button', { name: /^Sample premises: .*Calton/ }).dispatchEvent('click');
  const popup = page.locator('.map-point-popup');
  for (const control of [popup.getByRole('heading'), popup.getByRole('button', { name: 'Close popup' })]) await centerHit(control);
  const advice = popup.getByRole('button', { name: 'Recommended actions' });
  await advice.scrollIntoViewIfNeeded();
  await centerHit(advice);
}

try {
  const [{ eventDate, wardName }] = await Promise.all([checkPhone(), checkWide(), checkOverview()]);
  assert.deepEqual(errors, []);
  console.log('First page: controls and wards reachable from 320 to 1440px. 1440px: popup uncovered. 375px: primary controls >=44px, '
    + 'the rest >=24px, retries reachable; date', eventDate, 'and premise selected', wardName, 'with its URL settings and focus.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
