// Two-step login: the real module and real app functions, with a synthetic
// sign-in service. No live accounts or data.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.JKCREW_PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('app.js'), shots = process.env.JKCREW_SCREENSHOT_DIR;
const extract = name => { const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm')); assert(start >= 0, name); const tail = app.slice(start); return tail.slice(0, tail.indexOf('\n}') + 2); };
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.JKCREW_BROWSER_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  let checks = 0; const eq = (a, b, why) => { assert.deepEqual(a, b, why); checks++; }, ok = (a, why) => { assert(a, why); checks++; };
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
    await page.route('**/*', route => route.request().url() === 'http://qa.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width"></head><body><div id="app"></div></body></html>' }) : route.abort());
    await page.goto('http://qa.test/');
    for (const file of ['styles.css', 'account-security.css']) await page.addStyleTag({ content: read(file) });
    await page.evaluate(() => {
      window.app = document.querySelector('#app');
      window.qa = { factors: [], aal: 'aal1', sessionKnows: true, calls: [], notices: [], ready: 0, fail: '' };
      const mfa = {
        async getAuthenticatorAssuranceLevel() { if (qa.fail) return { data: null, error: Error(qa.fail) }; return { data: { currentLevel: qa.aal, nextLevel: qa.sessionKnows && qa.factors.some(f => f.status === 'verified') ? 'aal2' : qa.aal } }; },
        async listFactors() { if (qa.fail) return { data: null, error: Error(qa.fail) }; return { data: { all: [...qa.factors], totp: qa.factors.filter(f => f.status === 'verified') } }; },
        async enroll() { const f = { id: `f${qa.calls.length}`, status: 'unverified', factor_type: 'totp' }; qa.factors.push(f); qa.calls.push('enroll'); return { data: { id: f.id, totp: { qr_code: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="%23000"/></svg>', secret: 'MADEUPKEYMADEUPKEY' } } }; },
        async challengeAndVerify({ factorId, code }) { qa.calls.push(`verify:${factorId}`); if (code !== '123456') return { error: Object.assign(Error('Invalid TOTP code entered'), { code: 'mfa_verification_failed' }) }; qa.factors.find(f => f.id === factorId).status = 'verified'; qa.aal = 'aal2'; return { data: {} }; },
        async unenroll({ factorId }) { qa.calls.push(`unenroll:${factorId}`); qa.factors = qa.factors.filter(f => f.id !== factorId); return { data: {} }; },
      };
      window.client = { auth: { mfa, getSession: async () => ({ data: { session: { user: { id: 'coach' } } } }), signOut: async () => ({}) } };
      window.state = { user: { id: 'coach' }, profile: { role: 'coach' }, session: {} };
      window.withTimeout = promise => promise; window.isCoachRole = role => ['coach', 'admin'].includes(role);
      window.messageFrom = error => error.message; window.notify = message => qa.notices.push(message);
      window.cancelScreenLoading = () => {}; window.clearLocalAuthSession = () => {}; window.handleSessionOnce = async () => { qa.ready += 1; };
    });
    await page.addScriptTag({ content: read('account-security.js') });
    await page.addScriptTag({ content: ['accountSecurityOptions', 'coachTwoStepNeeded', 'renderTwoStepChallenge'].map(extract).join('\n') });
    const needed = () => page.evaluate(() => coachTwoStepNeeded());

    eq(await needed(), false, 'A coach without two-step login is not blocked');
    await page.evaluate(() => { void JKCAccountSecurity.remind(accountSecurityOptions()); });
    await page.locator('.two-step-dialog').waitFor(); await shot('remind');
    await page.locator('[data-later]').click();
    eq(await page.evaluate(() => JKCAccountSecurity.remind(accountSecurityOptions())), false, 'Later rests the reminder');

    await page.evaluate(() => { app.innerHTML = '<section class="panel"><div class="two-step-settings" id="card"></div></section>'; return JKCAccountSecurity.mountSettings({ ...accountSecurityOptions(), element: document.querySelector('#card') }); });
    ok((await page.locator('#card').textContent()).includes('Off'), 'Settings shows it is off');
    await page.locator('#card button').click(); await page.locator('.two-step-qr img').waitFor(); await shot('setup');
    await page.locator('#two-step-setup').fill('000000'); await page.locator('.two-step-dialog [type=submit]').click();
    await page.getByText('That code didn’t match').waitFor(); checks++;
    await page.locator('[data-cancel]').click(); await page.locator('.two-step-dialog').waitFor({ state: 'detached' });
    eq(await page.evaluate(() => qa.factors.length), 0, 'Cancelling leaves no half-finished set-up');
    await page.locator('#card button').click(); await page.locator('#two-step-setup').fill('123 456'); await page.locator('.two-step-dialog [type=submit]').click();
    await page.locator('.two-step-state.is-on').waitFor(); checks++; await shot('settings-on');
    eq(await page.evaluate(() => document.body.innerHTML.includes('MADEUPKEY')), false, 'The set-up key does not stay on the page');

    await page.evaluate(() => { qa.aal = 'aal1'; });
    eq(await needed(), true, 'The next sign-in needs a code');
    await page.evaluate(() => { qa.sessionKnows = false; });
    eq(await needed(), true, 'An older session learns about set-up on another device');
    await page.evaluate(() => { state.profile.role = 'athlete'; }); eq(await needed(), false, 'Riders are never asked');
    await page.evaluate(() => { state.profile.role = 'coach'; renderTwoStepChallenge(); });
    await shot('challenge');
    await page.locator('#two-step-code').fill('999999'); await page.locator('[data-two-step-form] [type=submit]').click();
    await page.getByText('That code didn’t match').waitFor(); eq(await page.evaluate(() => qa.ready), 0, 'A wrong code never opens the app');
    await page.locator('#two-step-code').fill('123456'); await page.locator('[data-two-step-form] [type=submit]').click();
    await page.waitForFunction(() => qa.ready === 1); checks++;
    eq(await needed(), false, 'The code opens this device');

    await page.evaluate(() => { qa.aal = 'aal1'; window.asked = JKCAccountSecurity.askCode(accountSecurityOptions()); });
    await page.locator('.two-step-dialog [data-cancel]').click(); eq(await page.evaluate(() => asked), false, 'Cancelling a password-reset code stops the change');
    await page.evaluate(() => { qa.fail = 'Failed to fetch'; }); eq(await needed(), false, 'Offline: the database, not this screen, keeps data private');

    for (const [file, needle] of [['index.html', 'account-security.js'], ['index.html', 'account-security.css'], ['sw.js', 'account-security.js'], ['privacy.html', 'ABN 25 123 100 832']]) ok(read(file).includes(needle), `${file} includes ${needle}`);
    eq((app.match(/\$\{privacyLinkHtml\(\)\}/g) || []).length, 2, 'Privacy policy is linked from sign-in and settings');
    eq(errors, [], 'No page errors');
    console.log(`PASS: ${checks} two-step login and privacy checks. No live accounts used.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
