/* Chat reporting and blocking, and deleting your own account.
   The database decides who may see, report or block what (see the
   chat_safety_account_deletion migration); these are the screens. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const REASONS = { mean: 'It’s mean or bullying', rude: 'Rude or not OK for kids', unsafe: 'Someone could get hurt', private: 'It shares private info', other: 'Something else' };
  const say = (error, fallback) => /fetch|network|timed out|timeout|connection/i.test(`${error?.message || error || ''}`) ? 'Connection problem. Check your internet and try again.' : fallback;
  const unwrap = ({ data, error }) => { if (error) throw error; return data; };

  function dialog(html, label) {
    const element = document.createElement('dialog');
    element.className = 'safety-dialog';
    element.dataset.accountScope = ''; element.dataset.recoveryScope = '';
    element.setAttribute('aria-label', label);
    element.innerHTML = html;
    document.body.append(element);
    element.addEventListener('close', () => element.remove());
    element.addEventListener('click', event => { if (event.target.closest('[data-close]')) close(element); });
    if (element.showModal) element.showModal(); else element.setAttribute('open', '');
    return element;
  }
  const close = element => { if (element.close) element.close(); else element.remove(); };

  async function press(button, message, action, fallback) {
    if (button.disabled) return;
    button.disabled = true; message.textContent = '';
    try { await action(); } catch (error) { if (message.isConnected) message.textContent = say(error, fallback); }
    finally { button.disabled = false; }
  }

  // post: { id, authorId, authorName, canBlock }
  function openReport({ client, post, coachName = 'your coach', notify = () => {}, onChanged = () => {} }) {
    const name = esc(post.authorName || 'this rider');
    // A report goes to the coaches, so it is the wrong place for a worry about one.
    if (!post.canBlock) {
      dialog('<h2>Worried about a coach’s message?</h2><p>Show it to your parent or an adult you trust. They can email <a href="mailto:info@jkcoaching.com.au">info@jkcoaching.com.au</a> or talk to your club.</p><p>If you don’t feel safe, tell an adult straight away.</p><button class="primary-btn wide" type="button" data-close>OK</button>', 'Report a coach’s message');
      return;
    }
    const blockButton = text => `<button class="secondary-btn wide" type="button" data-block>${text}</button>`;
    const element = dialog(`<div data-step><h2>What’s wrong with it?</h2><p>${esc(coachName)} will check it. ${name} won’t be told it was you.</p><div class="safety-reasons">${Object.entries(REASONS).map(([key, text]) => `<button class="secondary-btn wide" type="button" data-reason="${key}">${text}</button>`).join('')}</div><div class="safety-or">or</div>${blockButton(`Just hide ${name}’s messages`)}<p class="safety-note">If you don’t feel safe, tell your parent or an adult you trust straight away.</p></div><p class="safety-message" role="status" aria-live="polite"></p><button class="auth-text-btn" type="button" data-close>Cancel</button>`, 'Report a message');
    const message = element.querySelector('.safety-message');
    const bindBlock = () => element.querySelector('[data-block]')?.addEventListener('click', event => press(event.currentTarget, message, async () => {
      unwrap(await client.rpc('set_chat_block', { p_user: post.authorId, p_blocked: true }));
      close(element); notify(`${post.authorName || 'Their'} messages are hidden. You can undo this in Profile & settings.`); await onChanged();
    }, 'That didn’t work. Please try again.'));
    bindBlock();
    element.querySelectorAll('[data-reason]').forEach(button => button.addEventListener('click', () => press(button, message, async () => {
      unwrap(await client.rpc('report_chat_post', { p_post: post.id, p_reason: button.dataset.reason }));
      element.querySelector('[data-step]').innerHTML = `<h2>Thanks for speaking up</h2><p>${esc(coachName)} will check it.</p><p>Want to hide ${name}’s messages too? They won’t be told.</p>${blockButton(`Hide ${name}’s messages`)}`;
      element.querySelector(':scope > [data-close]').textContent = 'Done';
      bindBlock();
    }, 'Your report didn’t send. Please try again.')));
  }

  function reportsHtml(reports = []) {
    if (!reports.length) return '';
    return `<div class="safety-queue"><h3>Reported messages <span>${reports.length}</span></h3>${reports.map(report => `<article><p class="safety-quote">${esc(report.body || (report.has_clip ? 'Riding clip' : 'Message'))}</p><p class="safety-meta"><strong>${esc(report.author_name)}</strong> · ${esc(REASONS[report.reason] || REASONS.other)}<br>Reported by ${esc(report.reporter_name)}${report.still_there ? '' : ' · already removed'}</p><div class="safety-actions">${report.still_there ? `<button class="danger-btn" type="button" data-report-remove="${esc(report.id)}" data-post-id="${esc(report.post_id)}">Remove message</button>` : ''}<button class="secondary-btn" type="button" data-report-done="${esc(report.id)}">${report.still_there ? 'It’s fine' : 'Done'}</button></div></article>`).join('')}</div>`;
  }

  async function mountBlocks({ element, client, notify = () => {}, isCurrent = () => true }) {
    if (!element) return;
    let blocked;
    try { blocked = unwrap(await client.rpc('get_my_chat_blocks')) || []; } catch { return; }
    if (!element.isConnected || !isCurrent()) return;
    element.hidden = !blocked.length;
    element.innerHTML = blocked.length ? `<div class="settings-divider"></div><h3>Hidden in chat</h3><ul>${blocked.map(person => `<li><span>${esc(person.name)}</span><button class="secondary-btn" type="button" data-unblock="${esc(person.id)}" aria-label="Show ${esc(person.name)}’s messages again">Show again</button></li>`).join('')}</ul><p class="safety-message" role="status" aria-live="polite"></p>` : '';
    element.querySelectorAll('[data-unblock]').forEach(button => button.addEventListener('click', () => press(button, element.querySelector('.safety-message'), async () => {
      unwrap(await client.rpc('set_chat_block', { p_user: button.dataset.unblock, p_blocked: false }));
      notify('You’ll see their messages again.');
      await mountBlocks({ element, client, notify, isCurrent });
    }, 'That didn’t work. Please try again.')));
  }

  function openDelete({ client, role, onDeleted }) {
    const parent = role === 'parent';
    const element = dialog(`<form><h2>Delete your account?</h2><p>${parent ? 'This deletes your parent login and details. <strong>Your rider’s account stays.</strong>' : 'This deletes your login, trick lists, videos, points and chat messages. <strong>You can’t get them back.</strong>'}</p>${parent ? '' : '<p>Not sure? Talk to your parent or coach first.</p>'}<p>Your coach will be told you’ve left.</p><div class="field"><label for="delete-password">Your password</label><input id="delete-password" name="password" type="password" autocomplete="current-password" required></div><div class="field"><label for="delete-word">Type DELETE</label><input id="delete-word" name="word" autocomplete="off" autocapitalize="characters" spellcheck="false" required></div><p class="safety-message" role="status" aria-live="polite"></p><button class="danger-btn wide" type="submit">Delete my account</button><button class="auth-text-btn" type="button" data-close>Keep my account</button></form>`, 'Delete your account');
    const form = element.querySelector('form'), message = element.querySelector('.safety-message'), button = form.querySelector('[type=submit]');
    let busy = false;
    element.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      if (form.elements.word.value.trim().toUpperCase() !== 'DELETE') { message.textContent = 'Type DELETE in the second box.'; form.elements.word.focus(); return; }
      busy = true; button.disabled = true; element.querySelector('[data-close]').disabled = true; message.textContent = 'Deleting your account…';
      try {
        const { data, error } = await client.functions.invoke('delete-jkcrew-user', { body: { self: true, password: form.elements.password.value } });
        let reply = data;
        if (error) { try { reply = await error.context.json(); } catch { throw error; } }
        if (!reply?.deleted) { message.textContent = reply?.error || 'Your account wasn’t deleted. Please try again.'; return; }
        element.innerHTML = `<h2>Your account is deleted</h2><p>${reply.filesRemaining ? 'Some videos are still being removed. Email info@jkcoaching.com.au and we’ll finish it.' : 'Thanks for riding with us.'}</p><button class="primary-btn wide" type="button" data-close>OK</button>`;
        busy = false;
        element.addEventListener('close', () => onDeleted(), { once: true });
      } catch (error) { message.textContent = say(error, 'Your account wasn’t deleted. Please try again.'); }
      finally { busy = false; button.disabled = false; const keep = element.querySelector('[data-close]'); if (keep) keep.disabled = false; }
    });
  }

  // Bottom of Profile & settings, and the recovery and paused screens.
  async function mountAccount(options) {
    const { element, client, role, owner = false, notify = () => {}, isCurrent = () => true, onDeleted } = options;
    if (!element) return;
    element.dataset.accountScope = ''; element.dataset.recoveryScope = '';
    if (role === 'athlete' || role === 'parent') {
      element.innerHTML = '<button class="auth-text-btn safety-delete" type="button">Delete my account</button>';
      element.querySelector('button').addEventListener('click', () => openDelete({ client, role, onDeleted }));
      return;
    }
    if (owner) { element.innerHTML = ''; return; }
    let when;
    try { when = unwrap(await client.rpc('my_account_deletion_request', { p_action: 'status' })); } catch { return; }
    if (!element.isConnected || !isCurrent()) return;
    element.innerHTML = when
      ? `<p class="safety-note">You asked to delete your account on ${new Date(when).toLocaleDateString('en-AU', { day: 'numeric', month: 'long' })}. JK Coaching will finish it within 30 days.</p><button class="secondary-btn wide" type="button">Keep my account</button><p class="safety-message" role="status" aria-live="polite"></p>`
      : '<button class="auth-text-btn safety-delete" type="button">Delete my account</button><p class="safety-message" role="status" aria-live="polite"></p>';
    const button = element.querySelector('button');
    button.addEventListener('click', async () => {
      const ask = window.jkcConfirm || (text => Promise.resolve(window.confirm(text)));
      if (!when && !await ask('Your riders need another coach first, so JK Coaching will contact you and finish it within 30 days. You can cancel any time before then.', { title: 'Delete your coach account?', confirmLabel: 'Ask to delete', danger: true })) return;
      await press(button, element.querySelector('.safety-message'), async () => {
        unwrap(await client.rpc('my_account_deletion_request', { p_action: when ? 'cancel' : 'request' }));
        notify(when ? 'Your account stays.' : 'JK Coaching has your request.');
        await mountAccount(options);
      }, 'That didn’t work. Please try again.');
    });
  }

  window.JKCCrewSafety = { openReport, reportsHtml, mountBlocks, mountAccount };
})();
