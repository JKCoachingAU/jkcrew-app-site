// Trick Tracker: real module, list and styles in a browser, with fixture Tricktionary entries.
// Checks name matching, which box a landing ticks, level counts, the trick builder and phone layout.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require(process.env.JKCREW_PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const types = { '.js': 'text/javascript', '.css': 'text/css' };
const entries = [
  { title: 'TRUCK TUCK BAR SPINE', count: 3, tricktionaryCategory: 'spine' },
  { title: '3 whip to bar box', count: 2, tricktionaryCategory: 'box' },
  { title: 'Flair Bar', count: 4, tricktionaryCategory: 'air' },
  { title: 'OPPO TAILWHIP AIR', count: 1, tricktionaryCategory: 'air' },
  { title: 'Flip double whip', count: 5, tricktionaryCategory: 'foam' },
  { title: 'flip bar - 360 - truck', count: 9, tricktionaryCategory: 'box' },
  { title: 'Windshield wiper air', count: 1, manualCount: 1, tricktionaryCategory: 'air' },
  { title: 'Not a real trick name', count: 2 },
];
(async () => {
  let checks = 0;
  const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };
  const ok = (value, message) => { assert(value, message); checks++; };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/') {
      response.writeHead(200, { 'content-type': 'text/html' });
      return response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/shred-zone.css"><link rel="stylesheet" href="/trick-tracker.css"><style>body{margin:0;background:#071016}#app{display:block!important}#view{width:100%;max-width:1100px;margin:auto;padding:16px;box-sizing:border-box}</style></head><body><div id="app"><header class="topbar" style="height:64px">JKCREW</header><div class="content" style="padding:0"><main id="view"></main></div></div><script src="/trick-tracker.js"></script></body></html>');
    }
    const file = path.join(root, path.normalize(url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || !types[path.extname(file)]) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': types[path.extname(file)] });
    response.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, executablePath: process.env.JKCREW_BROWSER_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(origin + '/');
    await page.evaluate(async entries => {
      window.backs = 0;
      await JKCrewTrickTracker.mount({ root: document.querySelector('#view'), version: 'test', entries, riderName: 'Riley', onBack: () => { window.backs++; },
        headHtml: '<header class="tt-header"><button class="shred-zone-back" type="button" data-tt-back>Back</button><div><h1>TRICK <span>TRACKER</span></h1></div></header>' });
    }, entries);
    eq(await page.evaluate(() => typeof JKCrewTrickTrackerData), 'object', 'List loads on demand');
    const landed = await page.evaluate(entries => [...JKCrewTrickTracker.landedFrom(entries, JKCrewTrickTrackerData)].map(([name, record]) => [name, record.count, [...record.slots]]), entries);
    eq(landed, [['360 BAR TUCK BAR', 3, ['SPINE R']], ['360 WHIP TO BAR', 2, ['BOX R']], ['FLAIR BAR', 4, ['AIR R']], ['TAILWHIP', 1, ['AIR O']], ['WINDSHIELD WIPER', 2, ['AIR R']]], 'Titles match the list; foam, lines and unknown names are left out');
    eq(await page.locator('.tt-summary strong').textContent(), '5', 'Total landed shown');
    ok((await page.locator('.tt-summary').textContent()).includes('by Riley'), 'Rider named for coach and parent views');
    eq(await page.locator('.tt-tab[aria-selected="true"]').textContent(), 'Elite', 'Opens on the highest level with a landed trick');
    await page.click('[data-tt-view="advanced"]');
    eq(await page.locator('.tt-trick.is-done .tt-name').evaluateAll(items => items.map(item => item.firstChild.textContent)), ['360 WHIP TO BAR', 'WINDSHIELD WIPER', 'FLAIR BAR'], 'Level lists its landed tricks');
    await page.click('[data-tt-trick="FLAIR BAR"] > button');
    eq(await page.locator('[data-tt-trick="FLAIR BAR"] .tt-slot.is-on').allTextContents(), ['Regular'], 'Landing ticks its own box');
    await page.click('[data-tt-top="STREET"]');
    eq(await page.locator('.tt-group h3 em').evaluateAll(items => [...new Set(items.map(item => item.textContent))]), ['Street'], 'Filter keeps one category');
    await page.click('[data-tt-top="ALL"]');
    await page.fill('[data-tt-search]', 'decade');
    eq(await page.locator('.tt-trick .tt-name').evaluateAll(items => items.map(item => item.firstChild.textContent)), ['360 DECADE', 'DECADE'], 'Search narrows the level');
    ok(await page.locator('[data-tt-search]').evaluate(field => field === document.activeElement), 'Search keeps focus while typing');
    await page.fill('[data-tt-search]', '');
    await page.evaluate(() => window.scrollTo(0, 900));
    const before = await page.evaluate(() => window.scrollY);
    ok(before > 300, 'Level list is long enough to scroll on a phone');
    await page.evaluate(() => { const rows = [...document.querySelectorAll('.tt-trick > button')]; rows.find(row => { const box = row.getBoundingClientRect(); return box.top > 200 && box.bottom < 700; }).click(); });
    eq(await page.locator('.tt-slots').count(), 1, 'Tapping a trick part-way down opens it');
    ok(Math.abs(await page.evaluate(() => window.scrollY) - before) < 4, 'Tapping a trick does not throw the page back to the top');
    eq(await page.evaluate(() => { const tab = document.querySelector('.tt-tab[aria-selected="true"]'), box = tab.getBoundingClientRect(); const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return [box.top >= 64, hit === tab]; }), [true, true], 'Level tabs stay below the app top bar and can be tapped after scrolling');
    await page.click('[data-tt-view="build"]');
    await page.click('[data-tt-rotation="360"]');
    for (const move of ['BAR', 'TUCK', 'BAR']) await page.click(`[data-tt-move="${move}"]`);
    eq(await page.locator('.tt-result > strong').textContent(), '360 BAR TUCK BAR', 'Builder names the trick');
    eq(await page.locator('.tt-step .tt-mini b').allTextContents(), ['360 BAR TUCK BAR', '360 BAR TUCK BAR'], 'Each step repeats the trick beside its buttons');
    eq(await page.locator('[data-tt-move="BAR"]').evaluate(button => [button.getAttribute('aria-pressed'), button.querySelector('i').textContent]), ['true', '1 + 3'], 'Picked moves show as picked, with their order');
    eq(await page.locator('.tt-also').textContent(), 'Also called: TRUCK TUCK BAR', 'Builder gives the nickname');
    ok((await page.locator('.tt-result p').textContent()).includes('Elite') && (await page.locator('.tt-result p').textContent()).includes('Landed.'), 'Builder finds it on the list and knows it is landed');
    ok(await page.locator('[data-tt-move="WHIP"]').isDisabled(), 'Three moves at most');
    await page.click('[data-tt-jump]');
    eq(await page.locator('.tt-tab[aria-selected="true"]').textContent(), 'Elite', 'Show it jumps to the level');
    eq(await page.locator('[data-tt-trick="360 BAR TUCK BAR"] .tt-slot.is-on').allTextContents(), ['Regular'], 'Show it opens the trick');
    eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'No sideways scroll on a phone');
    await page.click('[data-tt-back]');
    eq(await page.evaluate(() => window.backs), 1, 'Back button calls back');
    if (process.env.JKCREW_SHOT) { await page.click('[data-tt-view="advanced"]'); await page.screenshot({ path: process.env.JKCREW_SHOT }); }
    eq(errors, [], 'No page errors');
    console.log(`PASS trick tracker (${checks} checks)`);
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); process.exit(1); });
