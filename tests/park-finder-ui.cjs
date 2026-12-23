// Park Finder screen: the real module and styles in a browser, with a local
// park feed, an in-memory stand-in for the two Supabase tables and a fake
// device location. No network, no real accounts.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require(process.env.JKCREW_PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const screenshotDir = process.env.JKCREW_SCREENSHOT_DIR || '';

const filler = Array.from({ length: 45 }, (_, i) => [`n${100 + i}`, `Filler park ${i + 1}`, -28.1 + (i % 9) * 0.001, 153.3 + Math.floor(i / 9) * 0.001, 's', 0]);
const feeds = {
  AU: [
    ['w1', 'Pizzey Skatepark', -28.069, 153.436, 's', 1],
    ['w2', 'Nerang Skate Park', -27.995, 153.335, 's', 0],
    ['n3', '', -28.03, 153.41, 'p', 0],
    ['w4', '<img src=x onerror="window.pwned=1">', -28.0, 153.42, 's', 0],
    ['w5', 'Burleigh BMX Track', -28.09, 153.44, 'b', 0],
    ['w6', 'Coomera Skate Park', -27.86, 153.32, 's', 2],
    ['w7', 'Far North Park', -27.7, 153.2, 's', 0],
    ['w8', 'Bonnyrigg Skatepark', -33.888, 150.883, 's', 0],
    ...filler,
  ],
  GB: [['w20', 'Southbank Undercroft', 51.507, -0.117, 's', 0]],
  DE: [['r30', 'Mellowpark', 52.46, 13.57, 'sb', 1], ['w31', 'Skatehalle Berlin', 52.507, 13.454, 's', 2]],
};

const stub = `
window.db = { park_favourites: [], park_trips: [] };
window.calls = []; window.failLists = false; window.navigations = [];
function run(qb) {
  calls.push({ table: qb.table, op: qb.op, payload: qb.payload && JSON.parse(JSON.stringify(qb.payload)), filters: qb.filters });
  if (window.failLists && qb.op === 'select') return { data: null, error: { message: 'offline' } };
  const rows = db[qb.table], match = r => qb.filters.every(([c, v]) => r[c] === v);
  if (qb.op === 'select') { const data = rows.filter(match); return { data: qb.single ? data[0] || null : data, error: null }; }
  if (qb.op === 'insert') { const now = new Date().toISOString(); const row = { ...(qb.table === 'park_trips' ? { id: 'trip-' + (rows.length + 1) } : {}), created_at: now, updated_at: now, ...qb.payload }; rows.push(row); return { data: qb.single ? row : [row], error: null }; }
  if (qb.op === 'update') { const hit = rows.filter(match); hit.forEach(r => Object.assign(r, qb.payload)); return { data: qb.single ? hit[0] || null : hit, error: null }; }
  if (qb.op === 'delete') { db[qb.table] = rows.filter(r => !match(r)); return { data: null, error: null }; }
}
function from(table) {
  const qb = { table, op: 'select', filters: [], payload: null, single: false };
  const api = {
    select() { return api; }, order() { return api; },
    insert(row) { qb.op = 'insert'; qb.payload = row; return api; },
    update(row) { qb.op = 'update'; qb.payload = row; return api; },
    delete() { qb.op = 'delete'; return api; },
    eq(c, v) { qb.filters.push([c, v]); return api; },
    single() { qb.single = true; return api; },
    then(resolve, reject) { return new Promise(r => setTimeout(r, 5)).then(() => run(qb)).then(resolve, reject); },
  };
  return api;
}
window.client = { from };
window.geo = { getCurrentPosition(ok) { setTimeout(() => ok({ coords: { latitude: 52.5163, longitude: 13.3777 } }), 5); } };
window.start = (feedBase) => JKCrewParkFinder.mount({
  root: document.querySelector('#view'), client, userId: 'rider-1', feedBase, geolocation: geo,
  headHtml: '<header class="pf-header"><button class="shred-zone-back" type="button" data-pf-back>Back</button><div><h1>PARK <span>FINDER</span></h1></div></header>',
  onBack: () => navigations.push('shredZone'),
});
`;

(async () => {
  let checks = 0;
  const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };
  const ok = (value, message) => { assert(value, message); checks++; };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const feed = url.pathname.match(/^\/feed\/([A-Z]{2})\.json$/);
    if (feed && feeds[feed[1]]) {
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify({ schemaVersion: 1, country: feed[1], checkedAt: '2026-12-21T16:40:00Z', parks: feeds[feed[1]] }));
    }
    if (url.pathname === '/') {
      response.writeHead(200, { 'content-type': 'text/html' });
      return response.end('<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/shred-zone.css"><link rel="stylesheet" href="/park-finder.css"><style>body{margin:0;background:#050706}#app{display:block!important}#view{width:100%;max-width:1100px;margin:auto;padding:12px;box-sizing:border-box}</style></head><body><div id="app"><main id="view"></main></div><script src="/park-finder.js"></script></body></html>');
    }
    const file = path.resolve(root, '.' + url.pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': { '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream' });
    response.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true, executablePath: process.env.JKCREW_BROWSER_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  async function fresh(width = 390, feedBase = origin + '/feed/') {
    const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
    const external = [], errors = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/');
    await page.addScriptTag({ content: stub });
    await page.evaluate(base => { window.cleanup = start(base); }, feedBase);
    return { page, context, external, errors };
  }
  const names = page => page.locator('.pf-card h3').allTextContents();
  const shot = (page, name) => screenshotDir && page.screenshot({ path: path.join(screenshotDir, `park-finder-${name}.png`), fullPage: true, animations: 'disabled' });

  try {
    // ---------- Find ----------
    let { page, context, external, errors } = await fresh();
    await page.locator('.pf-card').first().waitFor();
    eq(await page.locator('.pf-summary strong').textContent(), '51', 'Parks within 25 km of the Gold Coast');
    eq((await names(page)).slice(0, 2), ['Pump track', '<img src=x onerror="window.pwned=1">'], 'Nearest first; an unnamed park is named by its kind');
    eq(await page.evaluate(() => [window.pwned, document.querySelectorAll('#view img').length]), [undefined, 0], 'Park names from the map are shown as text only');
    eq(await page.locator('.pf-card').count(), 40, 'First page of results');
    await page.click('[data-pf-more]');
    eq(await page.locator('.pf-card').count(), 51, 'Show more reveals the rest');
    await page.click('[data-pf-kind="b"]');
    eq(await names(page), ['Burleigh BMX Track'], 'BMX filter');
    await page.click('[data-pf-kind="all"]');
    await page.click('[data-pf-radius="10"]');
    eq((await names(page)).sort(), ['<img src=x onerror="window.pwned=1">', 'Burleigh BMX Track', 'Nerang Skate Park', 'Pizzey Skatepark', 'Pump track'], 'Within 10 km');
    ok(await page.locator('.pf-card[data-pf-card="w1"] .pf-tag', { hasText: 'Lights' }).count() === 1, 'Lit parks are marked');
    await page.fill('[data-pf-search]', 'bonnyrigg');
    eq(await names(page), ['Bonnyrigg Skatepark'], 'Search looks across the whole country');
    ok(await page.locator('[data-pf-radius="10"]').isDisabled(), 'Distance is off while searching');
    eq(await page.evaluate(() => document.activeElement?.matches('[data-pf-search]')), true, 'Typing keeps focus in the search box');
    await page.fill('[data-pf-search]', '');
    await page.click('[data-pf-radius="25"]');
    ok((await page.locator('.pf-card[data-pf-card="n3"] a.pf-icon').getAttribute('href')).startsWith('https://www.google.com/maps/dir/?api=1&destination=-28.03,153.41'), 'Directions link to the park');
    await page.locator('[data-pf-pin="w6"]').dispatchEvent('click');
    ok(await page.locator('.pf-card.is-highlighted[data-pf-card="w6"]').count() === 1, 'Tapping a dot highlights the park');

    // ---------- Favourites ----------
    await page.click('[data-pf-fav="w2"]');
    await page.waitForFunction(() => db.park_favourites.length === 1);
    eq(await page.evaluate(() => { const { created_at, updated_at, ...row } = db.park_favourites[0]; return row; }),
      { user_id: 'rider-1', park_key: 'w2', country: 'AU', name: 'Nerang Skate Park', lat: -27.995, lon: 153.335, kinds: 's' }, 'Favourite saved with what the list needs');
    eq(await page.locator('[data-pf-count="favs"]').textContent(), '1', 'Favourite count');
    await page.click('[data-pf-tab="favs"]');
    eq(await names(page), ['Nerang Skate Park'], 'Favourites tab lists it');
    await page.click('[data-pf-fav="w2"]');
    await page.waitForFunction(() => db.park_favourites.length === 0);
    ok(await page.locator('.pf-empty', { hasText: 'Tap the heart' }).isVisible(), 'Removing it empties the tab');
    await page.click('[data-pf-tab="find"]');

    // ---------- Trip ----------
    for (const key of ['w1', 'w5', 'n3']) await page.click(`[data-pf-add="${key}"]`);
    ok((await page.locator('.pf-tray').textContent()).includes('3 parks'), 'Trip tray counts parks');
    await page.click('[data-pf-goto="trips"]');
    eq(await page.locator('.pf-stop strong').allTextContents(), ['Pizzey Skatepark', 'Burleigh BMX Track', 'Pump track'], 'Stops in the order added');
    await page.click('[data-pf-order]');
    eq(await page.locator('.pf-stop strong').allTextContents(), ['Pump track', 'Pizzey Skatepark', 'Burleigh BMX Track'], 'Best order is the shortest from the start');
    await page.click('[data-pf-move="2"][data-pf-dir="-1"]');
    eq(await page.locator('.pf-stop strong').allTextContents(), ['Pump track', 'Burleigh BMX Track', 'Pizzey Skatepark'], 'Stops can be moved');
    const route = new URL(await page.locator('.pf-plan a.pf-btn').getAttribute('href'));
    eq([route.searchParams.get('origin'), route.searchParams.get('destination'), route.searchParams.get('waypoints')], ['-28.0167,153.4', '-28.069,153.436', '-28.03,153.41|-28.09,153.44'], 'Route link starts at the chosen city');
    ok(await page.locator('[data-pf-trip-name]').inputValue() === 'Gold Coast trip', 'Trip is named after the start');
    await page.fill('[data-pf-trip-name]', 'Sunday <b>shred</b>');
    await page.click('[data-pf-save]');
    await page.waitForFunction(() => db.park_trips.length === 1);
    const saved = await page.evaluate(() => db.park_trips[0]);
    eq([saved.user_id, saved.name, saved.country, saved.start_label, saved.start_lat, saved.start_lon], ['rider-1', 'Sunday <b>shred</b>', 'AU', 'Gold Coast', -28.0167, 153.4], 'Trip saved with its start');
    eq(saved.stops, [
      { k: 'n3', n: 'Pump track', la: -28.03, lo: 153.41, t: 'p' },
      { k: 'w5', n: 'Burleigh BMX Track', la: -28.09, lo: 153.44, t: 'b' },
      { k: 'w1', n: 'Pizzey Skatepark', la: -28.069, lo: 153.436, t: 's' },
    ], 'Stops saved in order with exactly five fields');
    eq(await page.locator('.pf-trip h3').allTextContents(), ['Sunday <b>shred</b>'], 'Saved trip listed, name as text');
    await page.fill('[data-pf-trip-name]', 'Sunday session');
    await page.click('[data-pf-save]');
    await page.waitForFunction(() => db.park_trips[0].name === 'Sunday session');
    eq(await page.evaluate(() => [db.park_trips.length, calls.filter(c => c.op === 'update')[0].filters]), [1, [['id', 'trip-1'], ['user_id', 'rider-1']]], 'Saving again updates the same trip');
    await page.click('[data-pf-new]');
    ok(await page.locator('.pf-hint').isVisible(), 'New trip starts empty');
    await page.click('[data-pf-open="trip-1"]');
    eq(await page.locator('.pf-stop').count(), 3, 'Saved trip opens');
    await shot(page, 'trip-phone');
    await page.click('[data-pf-delete="trip-1"]');
    eq(await page.locator('[data-pf-delete="trip-1"]').textContent(), 'Tap again to delete', 'Delete asks for a second tap');
    eq(await page.evaluate(() => db.park_trips.length), 1, 'Nothing deleted after one tap');
    await page.click('[data-pf-delete="trip-1"]');
    await page.waitForFunction(() => db.park_trips.length === 0);
    ok(await page.locator('.pf-empty', { hasText: 'No saved trips yet.' }).isVisible(), 'Trip deleted');

    // ---------- Countries and location ----------
    await page.click('[data-pf-tab="find"]');
    await page.click('[data-pf-country="GB"]');
    await page.locator('.pf-card[data-pf-card="w20"]').waitFor();
    eq(await page.locator('[data-pf-place] option:checked').textContent(), 'Near London', 'UK starts at London');
    await page.click('[data-pf-locate]');
    await page.locator('.pf-card[data-pf-card="r30"]').waitFor();
    eq([await page.locator('[data-pf-country="DE"]').getAttribute('aria-pressed'), await page.locator('[data-pf-place] option:checked').textContent()], ['true', 'Near me'], 'Near me picks the country and centre');
    ok((await page.locator('[data-pf-status]').textContent()).includes('stays on this device'), 'Location promise is shown');
    await page.click('[data-pf-add="r30"]');
    await page.click('[data-pf-goto="trips"]');
    ok(!new URL(await page.locator('.pf-plan a.pf-btn').getAttribute('href')).searchParams.has('origin'), 'A trip from my location never puts it in the link');
    await page.click('[data-pf-save]');
    await page.waitForFunction(() => db.park_trips.length === 1);
    eq(await page.evaluate(() => [db.park_trips[0].start_label, db.park_trips[0].start_lat, db.park_trips[0].start_lon, db.park_trips[0].country]), ['My location', 52.52, 13.38, 'DE'], 'Saved start from my location is rounded to about 1 km');
    await page.click('[data-pf-new]');
    await page.click('[data-pf-goto="find"]');
    await page.click('[data-pf-add="w31"]');
    await page.click('[data-pf-country="AU"]');
    await page.locator('.pf-card[data-pf-card="n3"]').waitFor();
    await page.click('[data-pf-add="n3"]');
    ok((await page.locator('[data-pf-status]').textContent()).includes('one country'), 'A trip stays in one country');

    // ---------- Layout ----------
    await page.setViewportSize({ width: 360, height: 780 });
    await page.click('[data-pf-tab="find"]');
    eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'No sideways scrolling at 360 px');
    await shot(page, 'find-phone');
    await page.setViewportSize({ width: 1200, height: 860 });
    eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'No sideways scrolling on desktop');
    await shot(page, 'find-desktop');
    await page.click('[data-pf-back]');
    eq(await page.evaluate(() => navigations), ['shredZone'], 'Back returns to the Shred Zone');
    eq(external, [], 'No outside requests');
    eq(errors, [], 'No page errors');
    await context.close();

    // ---------- Failures ----------
    ({ page, context, errors } = await fresh(390, origin + '/missing/'));
    await page.locator('[data-pf-retry]').waitFor();
    ok(await page.locator('.pf-empty[role="alert"]', { hasText: "Couldn't load parks" }).isVisible(), 'A failed park download says so');
    await context.close();
    const failing = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    page = await failing.newPage();
    await page.goto(origin + '/');
    await page.addScriptTag({ content: stub + 'window.failLists = true;' });
    await page.evaluate(base => start(base), origin + '/feed/');
    await page.locator('.pf-card').first().waitFor();
    await page.waitForFunction(() => document.querySelector('[data-pf-status]').textContent.includes('Couldn’t load your favourites'));
    ok(await page.locator('[data-pf-fav="n3"]').isDisabled(), 'Favourites wait until the lists load');
    await failing.close();

    console.log(`park-finder-ui: ${checks} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
