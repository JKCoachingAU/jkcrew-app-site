// Coach top-bar leader button and the compact coach More page on phones.
// Uses the real helpers from app.js and the real styles.css, with a stubbed leaderboard.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require(process.env.JKCREW_PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..'), source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

function fn(start) {
  const from = source.indexOf(start);
  assert(from >= 0, 'Actual source found: ' + start);
  let depth = 0;
  for (let i = source.indexOf('{', from); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}' && --depth === 0) return source.slice(from, i + 1);
  }
  throw new Error('Unclosed function: ' + start);
}

// The shell only gives coaches the button, never riders, parents or recovery mode.
assert.match(source, /\$\{!recovery && isCoachRole\(role\) \? coachLeaderPillHtml\(\) : ""\}/, 'Shell adds the button for coaches only');
assert.match(source, /leaderPill\.addEventListener\("click", \(\) => navigate\("board"\)\)/, 'Button opens the Board');
assert.match(source, /leaderPill\.classList\.toggle\("is-current", view === "board"\);\n    refreshCoachLeaderPill\(\);/, 'navigate marks the Board and refreshes the leader');

const fixture = `
const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const state = { user: { id: 'coach-1' }, profile: { role: 'coach', is_platform_owner: true }, leaderboardVersion: 0 };
const isCoachRole = role => ['coach', 'admin'].includes(role);
const reviewWaitingBadgeHtml = () => '', navNotificationBadge = () => '';
window.calls = 0; window.board = []; window.fail = false; window.navigations = [];
async function getLeaderboard(options) {
  window.calls += 1; window.lastOptions = options;
  await new Promise(resolve => setTimeout(resolve, 20));
  if (window.fail) throw new Error('offline');
  return window.board;
}
function navigate(view) { navigations.push(view); }
${fn('function primaryNavButtonHtml(')}
${fn('function coachHubTone(')}
${fn('function coachHubCard(')}
${fn('async function renderCoachMore(')}
${fn('function coachLeaderPillHtml(')}
${fn('function coachLeaderFromRows(')}
${fn('function coachLeaderPillKey(')}
${fn('function applyCoachLeaderPill(')}
${fn('async function refreshCoachLeaderPill(')}
window.build = () => {
  const nav = [["command","Command"],["sessionViewer","Session"],["crew","Riders"],["videoReviews","Reviews"],["battleViewer","Challenges"],["coachTools","Tools"],["more","More"]];
  document.querySelector('#app').innerHTML = '<div class="app-shell coach-shell"><aside class="sidebar"></aside><div class="main-wrap"><header class="topbar"><div class="topbar-title"><img class="topbar-logo" src="icons/jkc-logo.png" alt="">JKCREW live</div><div class="topbar-actions">'
    + coachLeaderPillHtml()
    + '<span class="sync-status" id="sync-status"><i></i><b>Saved</b></span><button class="parent-notification-bell notification-centre-bell" id="notification-centre-bell" type="button" aria-label="Open notifications"><span aria-hidden="true">●</span><b>Updates</b><i aria-hidden="true"></i></button><div class="topbar-meta">Wed, 23 Dec</div></div></header><main id="view" class="content"></main></div><nav class="bottom-nav" style="--rider-nav-count:7">'
    + nav.map(item => primaryNavButtonHtml(item)).join('') + '</nav></div>';
  document.querySelector('#coach-leader-pill').addEventListener('click', () => navigate('board'));
  renderCoachMore();
};`;

// Optional: JKCREW_FONTSOURCE_PATH=<node_modules/@fontsource> loads the app's real fonts, so widths match phones.
const fontRoot = process.env.JKCREW_FONTSOURCE_PATH ? path.resolve(process.env.JKCREW_FONTSOURCE_PATH) : '';
const fontFiles = { 'Barlow Condensed': ['barlow-condensed', [600, 700, 800, 900]], Barlow: ['barlow', [400, 500, 600, 700]], 'Roboto Mono': ['roboto-mono', [500, 600, 700, 800]] };
const fontFaces = !fontRoot ? '' : Object.entries(fontFiles).flatMap(([family, [dir, weights]]) => weights.map(weight => {
  const file = `${dir}-latin-${weight}-normal.woff2`;
  return fs.existsSync(path.join(fontRoot, dir, 'files', file)) ? `@font-face{font-family:"${family}";font-weight:${weight};src:url(/fonts/${dir}/${file})}` : '';
})).join('');

(async () => {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://local');
    if (url.pathname === '/') {
      response.writeHead(200, { 'content-type': 'text/html' });
      return response.end('<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' + fontFaces + '</style><link rel="stylesheet" href="/styles.css"></head><body><div id="app"></div></body></html>');
    }
    if (fontRoot && url.pathname.startsWith('/fonts/')) {
      const [, , dir, file] = url.pathname.split('/');
      const font = path.join(fontRoot, path.basename(dir || ''), 'files', path.basename(file || ''));
      if (!font.startsWith(fontRoot) || !fs.existsSync(font)) { response.writeHead(404); return response.end(); }
      response.writeHead(200, { 'content-type': 'font/woff2' });
      return response.end(fs.readFileSync(font));
    }
    const file = path.join(root, path.normalize(url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'image/png' });
    response.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true, executablePath: process.env.JKCREW_BROWSER_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  let checks = 0;
  const check = (value, message) => { assert(value, message); checks += 1; };
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/'); await page.addScriptTag({ content: fixture });
    await page.evaluate(() => build());
    await page.evaluate(() => document.fonts.ready);
    const label = () => page.locator('[data-coach-leader]').textContent();
    const aria = () => page.locator('#coach-leader-pill').getAttribute('aria-label');

    check(await label() === 'Board', 'Shows Board before the leaderboard loads');
    await page.evaluate(() => { board = [{ athlete_id: 'a', display_name: 'Mia Rossi', weekly_points: 412 }, { athlete_id: 'b', display_name: 'Jax T', weekly_points: 388 }, { isBenchmarkBot: true, display_name: 'Pace bot', weekly_points: 999 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await label() === '#1 Mia', 'Shows the leader first name, ignoring the benchmark bot');
    check(await aria() === 'Open the leaderboard. Mia Rossi leads this week', 'Screen readers hear the full name');
    check(await page.evaluate(() => lastOptions.allowFallback === false && lastOptions.summary === true), 'Uses the verified, light leaderboard query');

    await page.evaluate(() => { board = [{ display_name: 'Changed', weekly_points: 900 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await page.evaluate(() => calls) === 1 && await label() === '#1 Mia', 'Reuses the result for a minute instead of loading on every tap');

    await page.evaluate(() => { state.leaderboardVersion += 1; board = [{ display_name: 'Ava K', weekly_points: 300 }, { display_name: 'Leo S', weekly_points: 300 }, { display_name: 'Noah P', weekly_points: 300 }, { display_name: 'Zed', weekly_points: 12.5 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await label() === '#1 Ava +2', 'Shows a shared first place');
    check(/Ava K and 2 more share first place/.test(await aria()), 'Shared first place is read out');

    await page.evaluate(() => { state.leaderboardVersion += 1; board = [{ display_name: 'Quiet', weekly_points: 0 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await label() === 'Board' && await aria() === 'Open the leaderboard', 'No points yet shows Board');

    await page.evaluate(() => { state.leaderboardVersion += 1; board = [{ display_name: '<img src=x onerror=window.hacked=1> Bad', weekly_points: 5 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await page.evaluate(() => !window.hacked && !document.querySelector('#coach-leader-pill img')), 'Rider names are shown as text, never as markup');

    await page.evaluate(() => { state.leaderboardVersion += 1; board = [{ display_name: 'Mia Rossi', weekly_points: 10 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    const before = await page.evaluate(() => calls);
    await page.evaluate(() => { state.leaderboardVersion += 1; fail = true; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await page.evaluate(() => calls) === before + 1, 'Tries once when the leaderboard fails');
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await page.evaluate(() => calls) === before + 1, 'Waits before trying again after a failure');
    check(await page.evaluate(() => Date.now() - state.coachLeaderPill.at) >= 40000, 'Retry is about 15 seconds away');

    await page.evaluate(() => { fail = false; state.user = { id: 'coach-2' }; board = [{ display_name: 'Ava K', weekly_points: 30 }]; });
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await label() === '#1 Ava', 'A different coach signing in loads their own board');

    await page.evaluate(() => Promise.all([refreshCoachLeaderPill(), refreshCoachLeaderPill()]));
    await page.evaluate(() => { state.leaderboardVersion += 1; });
    const beforeBurst = await page.evaluate(() => calls);
    await page.evaluate(() => Promise.all([refreshCoachLeaderPill(), refreshCoachLeaderPill(), refreshCoachLeaderPill()]));
    check(await page.evaluate(() => calls) === beforeBurst + 1, 'Quick repeat taps share one request');

    await page.locator('#coach-leader-pill').click();
    check(await page.evaluate(() => navigations.at(-1)) === 'board', 'Tapping the button opens the Board');
    await page.evaluate(() => { state.profile = { role: 'athlete' }; state.leaderboardVersion += 1; });
    const riderCalls = await page.evaluate(() => calls);
    await page.evaluate(() => refreshCoachLeaderPill());
    check(await page.evaluate(() => calls) === riderCalls, 'Never loads for a rider account');
    await page.evaluate(() => { state.profile = { role: 'coach', is_platform_owner: true }; });

    for (const [width, height] of [[390, 844], [375, 667], [320, 640]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => applyCoachLeaderPill({ name: 'Maximilian', fullName: 'Maximilian Long', others: 2 }));
      const layout = await page.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const pill = box(document.querySelector('#coach-leader-pill'));
        const items = [...document.querySelectorAll('.topbar-title, .topbar-actions > *')].filter(el => getComputedStyle(el).display !== 'none').map(box);
        const cards = [...document.querySelectorAll('.coach-more-grid .coach-hub-card')].map(box);
        return {
          overflow: document.documentElement.scrollWidth > innerWidth,
          titleLines: (() => { const text = [...document.querySelector('.topbar-title').childNodes].find(node => node.nodeType === 3 && node.textContent.trim()); const range = document.createRange(); range.selectNodeContents(text); return new Set([...range.getClientRects()].filter(r => r.width > 1).map(r => Math.round(r.bottom))).size; })(),
          labelShown: (() => { const span = document.querySelector('[data-coach-leader]'); return Math.round(span.getBoundingClientRect().width); })(),
          pillInside: pill.left >= 0 && pill.right <= innerWidth && pill.height >= 40,
          pillHidden: getComputedStyle(document.querySelector('#coach-leader-pill')).display === 'none',
          overlap: items.some((a, i) => items.some((b, j) => j > i && a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top && b.bottom > a.top)),
          oneColumn: cards.every(card => Math.abs(card.left - cards[0].left) < 1),
          cardHeights: cards.map(card => Math.round(card.height)),
          lastBottom: Math.max(...cards.map(card => card.bottom)),
          navTop: box(document.querySelector('.bottom-nav')).top,
          intro: getComputedStyle(document.querySelector('.coach-more-head p')).display,
          chevron: getComputedStyle(document.querySelector('.coach-more-grid .coach-hub-card'), '::after').content
        };
      });
      if (width < 340) check(!layout.overflow && layout.pillHidden, `${width}px: button steps aside on very small phones`);
      else check(!layout.overflow && layout.pillInside, `${width}px: button fits with no sideways scroll`);
      check(!layout.overlap, `${width}px: top bar items do not overlap`);
      check(layout.titleLines === 1, `${width}px: JKCREW live title stays on one line (${layout.titleLines} lines)`);
      check(layout.oneColumn && layout.cardHeights.every(h => h >= 64 && h <= 96), `${width}px: More is one compact column`);
      check(layout.intro === 'none' && layout.chevron.includes('›'), `${width}px: phone list drops the intro and shows a chevron`);
      if (width >= 375 && fontRoot) { // Text widths only match a phone with the app's real fonts loaded.
        const fits = await page.evaluate(() => { const span = document.querySelector('[data-coach-leader]'); applyCoachLeaderPill({ name: 'Mia', fullName: 'Mia Rossi', others: 0 }); const ok = span.scrollWidth <= span.clientWidth; applyCoachLeaderPill({ name: 'Ava', fullName: 'Ava K', others: 2 }); const tie = span.scrollWidth <= span.clientWidth; return ok && tie; });
        check(fits, `${width}px: a normal leader label shows in full`);
      }
      if (width === 320) await page.screenshot({ path: path.join(process.env.JKCREW_SCREENSHOT_DIR || require('node:os').tmpdir(), 'coach-leader-pill-320.png') });
      if (width === 390) {
        check(layout.lastBottom <= layout.navTop, '390px: all six More items fit above the tab bar');
        await page.evaluate(() => applyCoachLeaderPill({ name: 'Mia', fullName: 'Mia Rossi', others: 0 }));
        check(await page.evaluate(() => getComputedStyle(document.querySelector('.coach-leader-rank')).display) === 'none', '390px: the trophy stands in for #1');
        await page.screenshot({ path: path.join(process.env.JKCREW_SCREENSHOT_DIR || require('node:os').tmpdir(), 'coach-leader-pill-390.png') });
      }
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => applyCoachLeaderPill({ name: 'Mia', fullName: 'Mia Rossi', others: 0 }));
    check(await page.evaluate(() => getComputedStyle(document.querySelector('.coach-leader-rank')).display !== 'none' && document.querySelector('[data-coach-leader]').textContent === '#1 Mia'), 'Desktop shows #1 with the name');
    const desktop = await page.evaluate(() => ({ intro: getComputedStyle(document.querySelector('.coach-more-head p')).display, columns: getComputedStyle(document.querySelector('.coach-more-grid')).gridTemplateColumns.split(' ').length }));
    check(desktop.intro !== 'none' && desktop.columns > 1, 'Desktop keeps the card grid and intro');
    check(errors.length === 0, 'No page errors: ' + errors.join('; '));
    console.log(JSON.stringify({ status: 'PASS', checks }));
  } finally {
    await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
