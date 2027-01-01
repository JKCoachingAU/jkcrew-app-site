/* Coach login protection: Face ID / Touch ID (a passkey), or an authenticator app.
   The database refuses team data until it has been used (see the
   coach_two_step_login and coach_passkey_login migrations). */
(function () {
  'use strict';
  const LATER_DAYS = 7;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const laterKey = userId => `jkc-two-step-later-${userId}`;
  const timed = (promise, label, options) => options.withTimeout ? options.withTimeout(promise, label, 12000) : promise;
  const unwrap = ({ data, error }) => { if (error) throw error; return data; };

  function friendly(error, fallback) {
    const text = `${error?.code || ''} ${error?.message || error || ''}`;
    if (/invalid.*code|verification_failed|invalid totp/i.test(text)) return 'That code didn’t match. Codes change every 30 seconds, so try the newest one.';
    if (/passkey_disabled/i.test(text)) return 'Face ID login isn’t switched on for this app yet.';
    if (/webauthn_credential_not_found/i.test(text)) return 'That one isn’t set up for this account. Choose the one you set up for JKC.';
    if (/NotAllowed|ceremony|cancel|abort|not allowed/i.test(`${error?.name || ''} ${error?.cause?.name || ''} ${text}`)) return `${faceName()} didn’t finish. Please try again.`;
    if (/rate|too many/i.test(text)) return 'Too many tries. Wait a minute, then try the newest code.';
    if (/fetch|network|timed out|timeout|connection/i.test(text)) return 'Connection problem. Check your internet and try again.';
    return fallback;
  }

  // What the coach's own device calls it.
  function faceName() {
    const agent = navigator.userAgent || '';
    if (/iPhone/.test(agent)) return 'Face ID';
    if (/iPad/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1)) return 'Face ID or Touch ID';
    return /Mac/.test(agent) ? 'Touch ID' : 'Your device lock';
  }
  const inText = name => name === 'Your device lock' ? 'your device lock' : name;
  const faceSupported = options => Boolean(window.PublicKeyCredential && options.client.auth.signInWithPasskey);
  const FACE_KEY = 'jkc-face-login';
  const rememberFace = on => { try { if (on) localStorage.setItem(FACE_KEY, '1'); else localStorage.removeItem(FACE_KEY); } catch { /* private mode */ } };

  // { on: the account needs Face ID, used: this sign-in used it }
  async function faceLogin(options, action = 'status') {
    const { data, error } = await timed(options.client.rpc('coach_passkey_login', { p_action: action }), 'Login check', options);
    if (error && action === 'status' && /PGRST202|42883/.test(error.code || '')) return { on: false, used: false, missing: true };
    if (error) throw error;
    return data || { on: false, used: false, missing: true };
  }

  async function signInWithFace(options) {
    const data = unwrap(await options.client.auth.signInWithPasskey());
    const id = data?.user?.id || data?.session?.user?.id;
    if (options.userId && id && id !== options.userId) throw Object.assign(new Error('Different account'), { code: 'webauthn_credential_not_found' });
    return data;
  }

  // Runs one button press at a time and shows what went wrong beside it.
  function bindFaceButton(button, message, action) {
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true; message.textContent = `Waiting for ${inText(faceName())}…`;
      try { await action(); if (message.isConnected) message.textContent = ''; }
      catch (error) { if (message.isConnected) message.textContent = friendly(error, `${faceName()} couldn’t be checked. Please try again.`); }
      finally { button.disabled = false; }
    });
  }

  async function verifiedFactor(options) {
    const data = unwrap(await timed(options.client.auth.mfa.listFactors(), 'Two-step login check', options));
    return (data?.totp || []).find(factor => factor.status === 'verified') || null;
  }

  // 'none' = not set up, 'needed' = set up but no code entered on this device, 'done' = code entered.
  async function status(options) {
    const face = await faceLogin(options);
    if (face.on) return face.used ? 'done' : 'needed';
    const level = unwrap(await timed(options.client.auth.mfa.getAuthenticatorAssuranceLevel(), 'Two-step login check', options));
    if (level?.currentLevel === 'aal2') return 'done';
    if (level?.nextLevel === 'aal2') return 'needed';
    // The saved session may be older than the set-up on another device.
    return (await verifiedFactor(options)) ? 'needed' : 'none';
  }

  const codeField = id => `<div class="field"><label for="${id}">6-digit code</label><input id="${id}" name="code" class="two-step-code" inputmode="numeric" pattern="[0-9 ]*" autocomplete="one-time-code" maxlength="7" enterkeyhint="go" required placeholder="000000"></div>`;

  function bindCodeForm(form, message, action, isCurrent = () => true) {
    const input = form.querySelector('[name=code]'), button = form.querySelector('button[type=submit]');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (form.dataset.busy) return;
      const code = input.value.replace(/\D/g, '');
      if (code.length !== 6) { message.textContent = 'Enter all 6 numbers.'; input.focus(); return; }
      form.dataset.busy = '1'; button.disabled = true; message.textContent = 'Checking your code…';
      try { await action(code); }
      catch (error) {
        if (!isCurrent() || !form.isConnected) return;
        message.textContent = friendly(error, 'That code couldn’t be checked. Please try again.');
        input.value = ''; input.focus();
      } finally { delete form.dataset.busy; button.disabled = false; }
    });
  }

  async function submitCode(options, factorId, code) {
    unwrap(await timed(options.client.auth.mfa.challengeAndVerify({ factorId, code }), 'Two-step login', options));
  }

  // Full screen shown after the password, before any team data loads.
  async function renderChallenge(options) {
    const { app, onVerified, onSignOut, isCurrent = () => true } = options;
    let face = { on: false };
    try { face = await faceLogin(options); } catch { /* fall back to the code screen */ }
    if (!isCurrent()) return;
    if (face.on) {
      const name = inText(faceName());
      app.innerHTML = `<main class="coach-approval-page"><section class="coach-approval-card two-step-card" aria-labelledby="two-step-title"><img src="icons/jkc-logo.png?v=2.11.77" alt="JK Coaching"><span class="coach-approval-status">Password accepted</span><h1 id="two-step-title">One last check</h1><p>Use ${name} to open your team.</p><button class="primary-btn wide" type="button" data-face>Use ${name}</button><p class="two-step-message" role="status" aria-live="polite"></p><details class="two-step-help"><summary>Not working?</summary><p>On a computer, choose the option to use your phone, then scan the picture with it.</p><p>Lost your phone? Contact JK Coaching at info@jkcoaching.com.au. We’ll check it’s really you, then reset your login.</p></details><button class="auth-text-btn" type="button" data-two-step-signout>Sign out</button></section></main>`;
      bindFaceButton(app.querySelector('[data-face]'), app.querySelector('.two-step-message'), async () => { await signInWithFace(options); rememberFace(true); await onVerified(); });
      app.querySelector('[data-two-step-signout]').addEventListener('click', event => { event.currentTarget.disabled = true; void onSignOut(); });
      return;
    }
    app.innerHTML = `<main class="coach-approval-page"><section class="coach-approval-card two-step-card" aria-labelledby="two-step-title"><img src="icons/jkc-logo.png?v=2.11.77" alt="JK Coaching"><span class="coach-approval-status">Two-step login</span><h1 id="two-step-title">Enter your code</h1><p>Open your authenticator app and type the 6-digit code for JKC.</p><form data-two-step-form>${codeField('two-step-code')}<button class="primary-btn wide" type="submit">Continue</button></form><p class="two-step-message" role="status" aria-live="polite"></p><details class="two-step-help"><summary>Lost your phone?</summary><p>Contact JK Coaching at info@jkcoaching.com.au. We’ll check it’s really you, then reset your two-step login. Never share a code with anyone.</p></details><button class="auth-text-btn" type="button" data-two-step-signout>Sign out</button></section></main>`;
    const form = app.querySelector('[data-two-step-form]'), message = app.querySelector('.two-step-message');
    form.querySelector('input').focus({ preventScroll: true });
    bindCodeForm(form, message, async code => {
      const factor = await verifiedFactor(options);
      if (factor) await submitCode(options, factor.id, code);
      await onVerified();
    });
    app.querySelector('[data-two-step-signout]').addEventListener('click', event => { event.currentTarget.disabled = true; void onSignOut(); });
  }

  function dialog(html) {
    const element = document.createElement('dialog');
    element.className = 'two-step-dialog';
    element.innerHTML = html;
    document.body.append(element);
    element.addEventListener('close', () => element.remove());
    if (element.showModal) element.showModal(); else element.setAttribute('open', '');
    return element;
  }
  const closeDialog = element => { if (element.close) element.close(); else element.remove(); };

  // Used where a code is needed part-way through, such as a password reset.
  async function askCode(options) {
    const face = await faceLogin(options);
    return new Promise(resolve => {
      let passed = false;
      if (face.on) {
        const name = inText(faceName());
        const check = dialog(`<h2>Check it’s you</h2><p>Use ${name} to carry on.</p><button class="primary-btn wide" type="button" data-face>Use ${name}</button><p class="two-step-message" role="status" aria-live="polite"></p><button class="auth-text-btn" type="button" data-cancel>Cancel</button>`);
        check.addEventListener('close', () => resolve(passed));
        check.querySelector('[data-cancel]').addEventListener('click', () => closeDialog(check));
        bindFaceButton(check.querySelector('[data-face]'), check.querySelector('.two-step-message'), async () => { await signInWithFace(options); passed = true; closeDialog(check); });
        return;
      }
      const element = dialog(`<form data-two-step-form><h2>Enter your code</h2><p>Your account has two-step login. Type the 6-digit code from your authenticator app.</p>${codeField('two-step-ask')}<p class="two-step-message" role="status" aria-live="polite"></p><button class="primary-btn wide" type="submit">Continue</button><button class="auth-text-btn" type="button" data-cancel>Cancel</button></form>`);
      element.addEventListener('close', () => resolve(passed));
      element.querySelector('[data-cancel]').addEventListener('click', () => closeDialog(element));
      bindCodeForm(element.querySelector('form'), element.querySelector('.two-step-message'), async code => {
        const factor = await verifiedFactor(options);
        if (factor) await submitCode(options, factor.id, code);
        passed = true; closeDialog(element);
      });
    });
  }

  // Two taps: make the key, then prove it works before the account starts needing it.
  function setUpFace(options) {
    const name = inText(faceName());
    return new Promise(resolve => {
      let done = false, made = false;
      const element = dialog(`<h2>Sign in with ${name}</h2><p data-text>Your ${faceName() === 'Touch ID' ? 'computer' : 'device'} will ask to save a passkey for JKC. Say yes. There are no codes and no extra app.</p><button class="primary-btn wide" type="button" data-face>Set up ${name}</button><p class="two-step-message" role="status" aria-live="polite"></p><button class="auth-text-btn" type="button" data-cancel>Cancel</button>`);
      element.addEventListener('close', () => resolve(done));
      element.querySelector('[data-cancel]').addEventListener('click', () => closeDialog(element));
      const button = element.querySelector('[data-face]');
      bindFaceButton(button, element.querySelector('.two-step-message'), async () => {
        if (!made) {
          const { error } = await options.client.auth.registerPasskey();
          if (error && !/credential_exists|InvalidState|previously registered/i.test(`${error.code || ''} ${error.name || ''} ${error.message || ''}`)) throw error;
          made = true;
          element.querySelector('h2').textContent = 'Saved. Now try it';
          element.querySelector('[data-text]').textContent = `Use ${name} once more to check it works. Then it’s on.`;
          button.textContent = 'Check it works';
          return;
        }
        await signInWithFace(options);
        await faceLogin(options, 'on');
        rememberFace(true);
        done = true; closeDialog(element);
      });
    });
  }

  // "Sign in with Face ID" on the login page, only on a device that has used it.
  function mountSignIn({ client, form }) {
    let used = false;
    try { used = localStorage.getItem(FACE_KEY) === '1'; } catch { /* private mode */ }
    if (!used || !form || !faceSupported({ client })) return;
    const box = document.createElement('div');
    box.className = 'face-sign-in';
    box.innerHTML = `<button class="primary-btn wide" type="button">Sign in with ${inText(faceName())}</button><p class="two-step-message" role="status" aria-live="polite"></p><span>or use your password</span>`;
    form.before(box);
    // The app opens by itself once Supabase reports the new session.
    bindFaceButton(box.querySelector('button'), box.querySelector('p'), async () => { await signInWithFace({ client }); });
  }

  async function setUp(options) {
    const { client } = options;
    const factors = unwrap(await timed(client.auth.mfa.listFactors(), 'Two-step login check', options));
    // Clear a set-up that was started earlier and never finished.
    for (const factor of (factors?.all || []).filter(item => item.status !== 'verified')) await client.auth.mfa.unenroll({ factorId: factor.id });
    const enrolled = unwrap(await timed(client.auth.mfa.enroll({ factorType: 'totp', issuer: options.issuer || 'JKC Performance App', friendlyName: 'Authenticator app' }), 'Two-step set-up', options));
    return new Promise(resolve => {
      let done = false;
      const element = dialog(`<form data-two-step-form><h2>Set up two-step login</h2><ol class="two-step-steps"><li>Open your authenticator app. Passwords on iPhone, Google Authenticator and Microsoft Authenticator all work.</li><li>Scan this picture with it. <span class="two-step-qr"><img alt="Set-up picture for your authenticator app"></span><a class="two-step-open" hidden>On this phone? Add it straight to your app</a><details><summary>Show the set-up key</summary><p>Use this if you can’t scan the picture. Save it in your password manager too, so a lost phone doesn’t lock you out. Keep it private.</p><code class="two-step-key"></code></details></li><li>Type the 6-digit code it shows.</li></ol>${codeField('two-step-setup')}<p class="two-step-message" role="status" aria-live="polite"></p><button class="primary-btn wide" type="submit">Turn on</button><button class="auth-text-btn" type="button" data-cancel>Cancel</button></form>`);
      element.querySelector('.two-step-qr img').src = enrolled.totp.qr_code;
      element.querySelector('.two-step-key').textContent = enrolled.totp.secret;
      // You can't scan a picture on the phone that is showing it.
      const open = element.querySelector('.two-step-open');
      if (/^otpauth:\/\//.test(enrolled.totp.uri || '') && window.matchMedia?.('(pointer: coarse)').matches) { open.href = enrolled.totp.uri; open.hidden = false; }
      element.addEventListener('close', () => {
        if (!done) void Promise.resolve(client.auth.mfa.unenroll({ factorId: enrolled.id })).catch(() => {});
        resolve(done);
      });
      element.querySelector('[data-cancel]').addEventListener('click', () => closeDialog(element));
      bindCodeForm(element.querySelector('form'), element.querySelector('.two-step-message'), async code => {
        await submitCode(options, enrolled.id, code);
        done = true; closeDialog(element);
      });
    });
  }

  function renderFaceSettings(options, face) {
    const { element, client, isCurrent = () => true, notify = () => {} } = options;
    const alive = () => element.isConnected && isCurrent(), full = faceName().replace('Your device', 'Device'), name = inText(faceName());
    element.innerHTML = `<h3>${full} login <span class="two-step-state${face.on ? ' is-on' : ''}">${face.on ? 'On' : 'Off'}</span></h3><p>${face.on ? 'Only your face, fingerprint or device lock can open your team. Your password isn’t enough by itself.' : 'Protects your riders’ information if someone gets your password. No codes and no extra app.'}</p>${face.on ? '<button class="secondary-btn wide" type="button" data-add>Add this device</button><button class="auth-text-btn" type="button" data-off>Turn off</button>' : `<button class="primary-btn wide" type="button" data-on>Set up ${name}</button><button class="auth-text-btn" type="button" data-codes>Use an authenticator app instead</button>`}<p class="two-step-message" role="status" aria-live="polite"></p>`;
    const message = element.querySelector('.two-step-message');
    const on = (selector, action) => element.querySelector(selector)?.addEventListener('click', async event => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true; message.textContent = '';
      try { await action(); } catch (error) { if (alive()) message.textContent = friendly(error, 'That didn’t work. Please try again.'); }
      finally { button.disabled = false; }
    });
    const turnOn = (setup, text) => async () => { if (await setup(options)) { notify(text); if (alive()) await mountSettings(options); } };
    on('[data-on]', turnOn(setUpFace, `${full} login is on.`));
    on('[data-codes]', turnOn(setUp, 'Two-step login is on.'));
    on('[data-add]', async () => {
      await faceLogin(options, 'add');
      const { error } = await client.auth.registerPasskey();
      if (error && /credential_exists|InvalidState|previously registered/i.test(`${error.code || ''} ${error.name || ''} ${error.message || ''}`)) message.textContent = 'This device already works.';
      else if (error) throw error;
      else message.textContent = 'This device is added.';
      rememberFace(true);
    });
    on('[data-off]', async () => {
      if (!window.confirm(`Turn off ${name} login? Your riders’ information will be protected only by your password.`)) return;
      await faceLogin(options, 'off');
      rememberFace(false);
      // The account no longer needs them, so a failed tidy-up does no harm.
      try { for (const item of unwrap(await client.auth.passkey.list()) || []) await client.auth.passkey.delete({ passkeyId: item.id }); } catch { /* left over, unused */ }
      notify(`${full} login is off.`);
      if (alive()) await mountSettings(options);
    });
  }

  // Card in Profile & settings (coaches only).
  async function mountSettings(options) {
    const { element, client, isCurrent = () => true, notify = () => {} } = options;
    if (!element) return;
    const alive = () => element.isConnected && isCurrent();
    let factor = null, face = { on: false };
    try { face = await faceLogin(options); if (!face.on) factor = await verifiedFactor(options); }
    catch (error) {
      if (!alive()) return;
      element.innerHTML = `<h3>Two-step login</h3><p>${esc(friendly(error, 'Two-step login couldn’t be checked.'))}</p><button class="secondary-btn wide" type="button">Try again</button>`;
      element.querySelector('button').addEventListener('click', () => void mountSettings(options));
      return;
    }
    if (!alive()) return;
    if (face.on || (!factor && !face.missing && faceSupported(options))) { renderFaceSettings(options, face); return; }
    element.innerHTML = `<h3>Two-step login <span class="two-step-state${factor ? ' is-on' : ''}">${factor ? 'On' : 'Off'}</span></h3><p>${factor ? 'You’ll be asked for a code from your authenticator app when you sign in.' : 'Protects your riders’ information if someone gets your password. You’ll need an authenticator app on your phone.'}</p><button class="${factor ? 'secondary-btn' : 'primary-btn'} wide" type="button">${factor ? 'Turn off two-step login' : 'Set up two-step login'}</button><p class="two-step-message" role="status" aria-live="polite"></p>`;
    const button = element.querySelector('button'), message = element.querySelector('.two-step-message');
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      if (factor && !window.confirm('Turn off two-step login? Your riders’ information will be protected only by your password.')) return;
      button.disabled = true; message.textContent = '';
      try {
        if (factor) {
          if ((await status(options)) === 'needed' && !(await askCode(options))) return;
          unwrap(await timed(client.auth.mfa.unenroll({ factorId: factor.id }), 'Two-step login', options));
          notify('Two-step login is off.');
        } else if (await setUp(options)) notify('Two-step login is on.');
        else return;
        if (alive()) await mountSettings(options);
      } catch (error) {
        if (alive()) message.textContent = friendly(error, 'That didn’t work. Please try again.');
      } finally { button.disabled = false; }
    });
  }

  // A reminder after sign-in for coaches who haven't set it up. "Later" rests it for a week.
  async function remind(options) {
    const { userId, isCurrent = () => true, notify = () => {} } = options;
    try { if (Date.now() - Number(localStorage.getItem(laterKey(userId)) || 0) < LATER_DAYS * 864e5) return false; } catch { /* private mode */ }
    if (document.querySelector('.two-step-dialog, #whats-new-modal')) return false;
    let current;
    try { current = await status(options); } catch { return false; }
    if (current !== 'none' || !isCurrent() || document.querySelector('dialog[open], #whats-new-modal')) return false;
    let offered = false;
    try { offered = !(await faceLogin(options)).missing; } catch { return false; }
    if (!isCurrent() || document.querySelector('dialog[open], #whats-new-modal')) return false;
    const face = offered && faceSupported(options), name = inText(faceName());
    const element = dialog(`<h2>Protect your riders</h2><p>${face ? `Sign in with ${name}, so a stolen password isn’t enough to open your team. It’s two taps.` : 'Turn on two-step login so a stolen password isn’t enough to open your team. It takes about two minutes and you’ll need your phone.'}</p><button class="primary-btn wide" type="button" data-start>Set it up</button><button class="auth-text-btn" type="button" data-later>Later</button><p class="two-step-message" role="status" aria-live="polite"></p>`);
    const rest = () => { try { localStorage.setItem(laterKey(userId), String(Date.now())); } catch { /* private mode */ } };
    element.addEventListener('cancel', rest);
    element.querySelector('[data-later]').addEventListener('click', () => { rest(); closeDialog(element); });
    element.querySelector('[data-start]').addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      try { const turnedOn = await (face ? setUpFace : setUp)(options); closeDialog(element); if (turnedOn) notify(face ? `${faceName()} login is on.` : 'Two-step login is on.'); }
      catch (error) { button.disabled = false; element.querySelector('.two-step-message').textContent = friendly(error, 'Set-up couldn’t start. Please try again.'); }
    });
    return true;
  }

  window.JKCAccountSecurity = { status, renderChallenge, askCode, mountSettings, mountSignIn, remind };
})();
