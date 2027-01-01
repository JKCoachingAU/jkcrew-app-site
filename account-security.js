/* Two-step login for coaches, using an authenticator app.
   The database refuses team data until the code is entered (see the
   coach_two_step_login migration); these screens are how a coach enters it. */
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
    if (/rate|too many/i.test(text)) return 'Too many tries. Wait a minute, then try the newest code.';
    if (/fetch|network|timed out|timeout|connection/i.test(text)) return 'Connection problem. Check your internet and try again.';
    return fallback;
  }

  async function verifiedFactor(options) {
    const data = unwrap(await timed(options.client.auth.mfa.listFactors(), 'Two-step login check', options));
    return (data?.totp || []).find(factor => factor.status === 'verified') || null;
  }

  // 'none' = not set up, 'needed' = set up but no code entered on this device, 'done' = code entered.
  async function status(options) {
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
  function renderChallenge(options) {
    const { app, onVerified, onSignOut } = options;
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
  function askCode(options) {
    return new Promise(resolve => {
      let passed = false;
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

  // Card in Profile & settings (coaches only).
  async function mountSettings(options) {
    const { element, client, isCurrent = () => true, notify = () => {} } = options;
    if (!element) return;
    const alive = () => element.isConnected && isCurrent();
    let factor = null;
    try { factor = await verifiedFactor(options); }
    catch (error) {
      if (!alive()) return;
      element.innerHTML = `<h3>Two-step login</h3><p>${esc(friendly(error, 'Two-step login couldn’t be checked.'))}</p><button class="secondary-btn wide" type="button">Try again</button>`;
      element.querySelector('button').addEventListener('click', () => void mountSettings(options));
      return;
    }
    if (!alive()) return;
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
    const element = dialog('<h2>Protect your riders</h2><p>Turn on two-step login so a stolen password isn’t enough to open your team. It takes about two minutes and you’ll need your phone.</p><button class="primary-btn wide" type="button" data-start>Set it up</button><button class="auth-text-btn" type="button" data-later>Later</button><p class="two-step-message" role="status" aria-live="polite"></p>');
    const rest = () => { try { localStorage.setItem(laterKey(userId), String(Date.now())); } catch { /* private mode */ } };
    element.addEventListener('cancel', rest);
    element.querySelector('[data-later]').addEventListener('click', () => { rest(); closeDialog(element); });
    element.querySelector('[data-start]').addEventListener('click', async event => {
      const button = event.currentTarget; button.disabled = true;
      try { const turnedOn = await setUp(options); closeDialog(element); if (turnedOn) notify('Two-step login is on.'); }
      catch (error) { button.disabled = false; element.querySelector('.two-step-message').textContent = friendly(error, 'Set-up couldn’t start. Please try again.'); }
    });
    return true;
  }

  window.JKCAccountSecurity = { status, renderChallenge, askCode, mountSettings, remind };
})();
