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
async function target(locator,min=24){
 const r=await locator.boundingBox();
 assert(r && r.width + .01 >= min && r.height + .01 >= min,JSON.stringify({size:r,min,element:await locator.evaluate(n=>n.outerHTML)}));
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
async function visibleMarker(page,cls){
 const nodes=page.locator(cls);
 await nodes.first().waitFor();
 const count=await nodes.count();
 for(let i=0;i<count;i++){
  const node=nodes.nth(i);
  if(await node.evaluate(n=>{
    const r=n.getBoundingClientRect();
    return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }))return node;
 }
 throw Error('No hit-testable marker for '+cls);
}
(async()=>{
 const browser=await chromium.launch({args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 const errors=[];
 try{
  const page=await browser.newPage({...devices['Pixel 5'],viewport,colorScheme:'light',locale:'en-US',timezoneId:'America/New_York',ignoreHTTPSErrors:true});
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.violations=[];document.addEventListener('securitypolicyviolation',e=>window.violations.push(e.violatedDirective));});
  const wardRows=(await (await page.request.get(api+'/api/strategic/wards.geojson?source=model')).json()).features;
  const pin=wardRows.at(-1).properties.ward_id;
  let failPremises=true;
  await page.route('**/api/premises?*',route=>{
    if(failPremises){failPremises=false;return route.fulfill({status:503,json:{detail:'Test service unavailable'}});}
    return route.continue();
  });
  let failForecast = true;
  let failWards = true;
  await page.route(api + '/api/status', (route) => {
    if (!failForecast) return route.continue();
    failForecast = false;
    return route.fulfill({ status: 503, json: { detail: 'Test forecast unavailable' } });
  });
  await page.route(api + '/api/strategic/wards.geojson?source=mock', (route) => {
    if (!failWards) return route.continue();
    failWards = false;
    return route.fulfill({ status: 503, json: { detail: 'Test ward data unavailable' } });
  });
  await page.route('**/styles/liberty',route=>route.abort('failed'));
  const start=origin+'/?view=map&source=model&fy=2&layers=events,premises,forecast&pin='+pin;
  await page.goto(start);
  const options=page.getByRole('button',{name:/Map options · 2 on/});
  await options.waitFor();
  const alert=page.getByRole('alert').filter({hasText:'Could not load sample premises'});
  const retry=alert.getByRole('button',{name:'Retry'});
  const useBoundaries=page.getByRole('button',{name:'Use ward boundaries only'});
  const streetsRetry=page.getByRole('button',{name:'Retry street map'});
  const credit=page.getByRole('link',{name:'Office for National Statistics'});
  const forecastRetry = page.locator('.explorer-recovery').getByRole('button', { name: 'Retry', exact: true });
  const wardRetry = page.getByRole('button', { name: 'Retry wards' });
  const streetCredit = page.getByRole('link', { name: 'OpenFreeMap', exact: true });
  for (const action of [forecastRetry, wardRetry, retry, streetsRetry, useBoundaries, streetCredit]) {
    await action.scrollIntoViewIfNeeded();
    await centerHit(action);
    await target(action);
  }
  await forecastRetry.tap();
  await forecastRetry.waitFor({ state: 'hidden' });
  await wardRetry.waitFor({ state: 'hidden' });
  for(const button of [retry,streetsRetry,useBoundaries,credit]) await target(button);
  const notice=page.locator('.map-feed-notices');
  const [noticeBox,legendBox,creditsBox,toolBox]=await Promise.all(
   [notice,page.locator('.legend-card'),page.locator('.map-credits'),page.locator('.explorer-map-tools')].map(n=>n.boundingBox()));
  const overlap=(a,b)=>Math.min(a.x+a.width,b.x+b.width)>Math.max(a.x,b.x)&&Math.min(a.y+a.height,b.y+b.height)>Math.max(a.y,b.y);
  for(const box of [legendBox,creditsBox,toolBox]) assert(!overlap(noticeBox,box),JSON.stringify({noticeBox,box}));
  if (screenshots) await page.screenshot({ path: join(screenshots, 'recovery-375.png') });
  const legendToggle = page.getByRole('button', { name: 'Legend & source' });
  await page.getByRole('button', { name: 'Browse wards' }).tap();
  await page.getByRole('option', { name: /^Anderston/ }).tap();
  for (const [snap, next] of [['peek','half'], ['half','full'], ['full','peek']]) {
    const sheet = page.locator('.explorer-panel[data-snap="' + snap + '"]');
    await sheet.waitFor();
    for (const expanded of [false, true]) {
      if (expanded) await legendToggle.tap();
      for (const action of [retry, streetsRetry, useBoundaries, credit]) {
        await action.scrollIntoViewIfNeeded();
        await centerHit(action);
      }
      if (expanded) await legendToggle.tap();
    }
    const label = next === 'peek' ? 'Collapse map options to peek' : 'Expand map options to ' + next;
    await sheet.getByRole('button', { name: label }).tap();
  }
  await page.getByRole('button', { name: 'Close map options' }).tap();
  await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
  await retry.tap();
  await alert.waitFor({state:'hidden'});
  // With the street map notice still up, a popup on the shortest phone opens clear of it.
  await page.setViewportSize({width:320,height:568});
  const blockedPremise=page.locator('.premises-marker-icon-root').first();
  await blockedPremise.focus();
  await blockedPremise.press('Enter');
  const blockedPopup=page.locator('.map-point-popup');
  await centerHit(blockedPopup.getByRole('heading',{level:3}));
  await centerHit(blockedPopup.getByRole('button',{name:'Close popup'}));
  await blockedPopup.getByRole('button',{name:'Close popup'}).tap();
  await blockedPopup.waitFor({state:'detached'});
  // Nor may the map tools cover the close button on a short phone.
  for (const size of [{width:375,height:553},{width:360,height:560}]) {
    await page.setViewportSize(size);
    await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
    await blockedPremise.focus();
    await blockedPremise.press('Enter');
    await centerHit(blockedPopup.getByRole('button',{name:'Close popup'}));
    await blockedPopup.getByRole('button',{name:'Close popup'}).tap();
    await blockedPopup.waitFor({state:'detached'});
  }
  await page.setViewportSize(viewport);
  await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
  await useBoundaries.tap();
  await page.waitForFunction(()=>document.activeElement?.classList.contains('map-options-opener'));
  await streetsRetry.waitFor({state:'hidden'});
  const primary=[
    page.getByRole('link',{name:'Fire Sight overview'}),
    page.locator('.site-night-toggle'),
    page.getByRole('combobox',{name:'Find a ward'}),
    page.getByRole('button',{name:'Browse wards'}),
    options,
    page.getByRole('button',{name:'Zoom in'}),
    page.getByRole('button',{name:'Zoom out'}),
    page.getByRole('button',{name:'Show all Glasgow'}),
    page.getByRole('button',{name:'Layers'}),
  ];
  for(const control of primary) await target(control,44);
  await page.getByRole('checkbox', { name: 'Night mode' }).check();
  for(const control of primary) await target(control,44);
  await centerHit(credit);
  await page.getByRole('checkbox', { name: 'Night mode' }).uncheck();
  const eventMarker=await visibleMarker(page,'.event-marker-icon-root');
  await target(eventMarker);
  await eventMarker.tap();
  const eventPopup=page.locator('.map-point-popup');
  await eventPopup.waitFor();
  const eventDate=await eventPopup.getByText('Date',{exact:true}).locator('..').locator('strong').textContent();
  assert.match(eventDate,/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  await target(eventPopup.getByRole('button',{name:'Close popup'}));
  await eventPopup.getByRole('button',{name:'Close popup'}).tap();
  // The closed popup fades out, so wait for it to go before another one opens.
  await eventPopup.waitFor({state:'detached'});
  await page.getByRole('button', { name: 'Show all Glasgow' }).tap();
  const premise=page.locator('.premises-marker-icon-root').first();
  const premiseLabel=await premise.getAttribute('title');
  await target(premise);
  await premise.focus();
  await premise.press('Enter');
  const popup=page.locator('.map-point-popup');
  const wardLink=popup.getByRole('button',{name:/^View /});
  await wardLink.waitFor();
  await target(wardLink,44);
  await target(popup.getByRole('button',{name:'Recommended actions'}));
  await displayedControls(page,'.map-point-popup button, .map-point-popup a');
  await centerHit(wardLink);
  const scrolling=await popup.evaluate(root=>[...root.querySelectorAll('*')].filter(n=>['auto','scroll'].includes(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight).length);
  assert(scrolling<=1);
  if (screenshots) await page.screenshot({ path: join(screenshots, 'premise-375.png') });
  const wardName=(await wardLink.textContent()).slice(5);
  await wardLink.tap();
  await popup.waitFor({state:'hidden'});
  const heading=page.getByRole('heading',{name:wardName,exact:true});
  await heading.waitFor();
  const chosen=new URL(page.url()).searchParams;
  assert.equal(chosen.get('ward'),wardRows.find(row=>row.properties.ward_name===wardName).properties.ward_id);
  assert.equal(chosen.get('pin'),pin);
  assert.equal(chosen.get('fy'),'2');
  for(const layer of ['events','premises','forecast','boundaries'])assert(chosen.get('layers').includes(layer));
  await page.getByRole('button',{name:'Expand map options to half'}).tap();
  const timeline=page.getByRole('slider',{name:'Forecast timeline'});
  await target(timeline,44);
  await timeline.press('ArrowRight');
  assert.match(await timeline.getAttribute('aria-valuetext'),/FY /);
  assert.equal(new URL(page.url()).searchParams.get('ward'),chosen.get('ward'));
  await displayedControls(page,'.explorer-panel button, .explorer-panel summary, .explorer-panel a');
  const legend=page.getByRole('button',{name:'Legend & source'});
  await legend.tap();
  await displayedControls(page,'.legend-card button, .map-credits a');
  await legend.tap();
  const wardUrl = page.url();
  await premise.focus();
  await premise.press('Enter');
  await wardLink.focus();
  await wardLink.press('Escape');
  await popup.waitFor({ state: 'hidden' });
  assert.equal(page.url(), wardUrl);
  await heading.waitFor();
  await page.waitForFunction(title => document.activeElement?.title === title, premiseLabel);
  await page.getByRole('button', { name: 'Close map options' }).tap();
  await page.waitForFunction(title => document.activeElement?.title === title, premiseLabel);
  assert.deepEqual(await page.evaluate(()=>window.violations),[]);
  // On a wide screen, neither the other markers nor the page's controls may cover a popup.
  const wide=await browser.newPage({viewport:{width:1440,height:900}});
  wide.setDefaultTimeout(7000);
  wide.on('pageerror',e=>errors.push(e.message));
  await wide.route('**/styles/liberty',route=>route.abort('failed'));
  await wide.goto(origin+'/?view=map&source=model&layers=events,premises,boundaries');
  const calton=wide.getByRole('button',{name:/^Sample premises: .*Calton/});
  await calton.dispatchEvent('click');
  const widePopup=wide.locator('.map-point-popup');
  for(const control of [
    widePopup.getByRole('heading'),
    widePopup.getByRole('button',{name:'Close popup'}),
    widePopup.getByRole('button',{name:'Recommended actions'}),
  ]) await centerHit(control);
  // A popup opened on a short phone while the street map is still loading stays clear of the header
  // once the map has loaded and the popup has grown into the notice's room.
  const short=await browser.newPage({...devices['Pixel 5'],viewport:{width:320,height:568}});
  short.setDefaultTimeout(7000);
  short.on('pageerror',e=>errors.push(e.message));
  let loadStreets;
  const streets=new Promise(done=>{loadStreets=done;});
  await short.route('**/styles/liberty',async route=>{
    await streets;
    await route.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:8,sources:{},layers:[]}});
  });
  await short.goto(origin+'/?view=map&layers=events,premises');
  const loading=short.getByText('Loading street map');
  await loading.waitFor();
  // The highest marker, so that the popup has to be panned down to fit and ends right under the header.
  const premises=short.locator('.premises-marker-icon-root');
  await premises.first().waitFor();
  const heights=await premises.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().y));
  const early=premises.nth(heights.indexOf(Math.min(...heights)));
  await early.focus();
  await early.press('Enter');
  const earlyPopup=short.locator('.map-point-popup');
  const earlyHeading=earlyPopup.getByRole('heading',{level:3});
  const earlyClose=earlyPopup.getByRole('button',{name:'Close popup'});
  await centerHit(earlyHeading);
  await centerHit(earlyClose);
  loadStreets();
  await loading.waitFor({state:'detached'});
  await centerHit(earlyHeading);
  await centerHit(earlyClose);
  await earlyClose.tap();
  await earlyPopup.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('1440px: popup heading, close and advice button uncovered. 375px: primary >=44px, rendered legend/popup/credit/retry/buttons >=24px; retries hit-testable; date',eventDate,'and premise selected',wardName,'with active URL settings and focus restoration.');
 }finally{await browser.close()}
})().catch(error => { console.error(error); process.exitCode = 1; });
