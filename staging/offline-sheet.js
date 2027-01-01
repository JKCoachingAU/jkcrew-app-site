/* Offline mode for riders.
   - Keeps this week's trick list on the phone.
   - Ticks made with no signal wait in an outbox, then send by themselves.
   Every saved action sets a trick to "landed" or "not landed" (never "add one"),
   and the database pays each trick once, so sending twice can't add points twice.
   Daily Tricks stay online: the server times them. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const KEY = userId => `jkcrew-offline:${userId}`;
  const TICKS = new Set(['record_assignment_action_at_venue', 'record_line_action_at_venue', 'record_other_try_action']);
  const ATTEMPT = 'set_percentage_attempt_at_venue', MAX = 300;
  let host = { client: null, user: () => ({}), sent: () => {}, changed: () => {}, tokenKey: '' }, sending = null, timer = 0;

  const read = userId => { try { const saved = JSON.parse(localStorage.getItem(KEY(userId)) || 'null'); return { sheet: saved?.sheet || null, outbox: Array.isArray(saved?.outbox) ? saved.outbox : [] }; } catch { return { sheet: null, outbox: [] }; } };
  const write = (userId, data) => { try { if (!data.sheet && !data.outbox.length) localStorage.removeItem(KEY(userId)); else localStorage.setItem(KEY(userId), JSON.stringify(data)); return true; } catch { return false; } };
  const today = zone => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); } };
  const weekOver = sheet => { const end = new Date(`${sheet.weekStart}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 7); return today(sheet.zone) >= end.toISOString().slice(0, 10) || today(sheet.zone) < sheet.weekStart; };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function saveSheet(userId, sheet) {
    if (!userId || !sheet?.weekStart) return;
    const data = read(userId);
    write(userId, { ...data, sheet: { ...sheet, userId, savedAt: Date.now() } });
  }
  const clearSheet = userId => { if (userId) { const data = read(userId); write(userId, { ...data, sheet: null }); } };

  // ---- Outbox ----
  const me = () => host.user() || {};
  const outbox = (userId = me().id) => userId ? read(userId).outbox : [];
  const waitingFor = (assignmentId, attempt = 0) => outbox().find(item => item.key === `${assignmentId}:${attempt}`) || null;
  const attemptsFor = assignmentId => outbox().filter(item => item.name === ATTEMPT && item.args.p_assignment_id === assignmentId);

  function queue(name, args, userId = me().id) {
    if (!userId || (!TICKS.has(name) && name !== ATTEMPT) || !args?.p_assignment_id) return false;
    const data = read(userId), trick = data.sheet?.tricks?.find(item => item.id === args.p_assignment_id);
    // Only the rider's own current list can be saved for later.
    if (!trick || trick.category === 'daily' || weekOver(data.sheet)) return false;
    const key = `${args.p_assignment_id}:${name === ATTEMPT ? Number(args.p_attempt_number) : 0}`;
    const rest = data.outbox.filter(item => item.key !== key);
    if (rest.length >= MAX) return false;
    const saved = write(userId, { ...data, outbox: [...rest, { key, name, args, label: trick.name, category: trick.category, at: Date.now() }] });
    if (saved) { host.changed(); soon(); }
    return saved;
  }

  const transient = error => { const status = Number(error?.status || error?.statusCode || 0), text = `${error?.name || ''} ${error?.message || error || ''}`; return status >= 500 || status === 401 || status === 408 || status === 429 || /jwt|expired|abort|timeout|timed out|fetch|network|connection|load failed|lockmanager|temporarily/i.test(text) || /^(08|53|57P01|PGRST0|PGRST30)/i.test(String(error?.code || '')); };
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => void send(), 30000); };

  async function send() {
    const userId = me().id;
    if (!host.client || !userId || me().role !== 'athlete' || navigator.onLine === false || !outbox(userId).length) return;
    if (sending) return sending;
    const run = async () => {
      let sent = 0; const failed = [];
      const same = () => me().id === userId;
      // Skip ticks the server already has, e.g. when the reply was lost but the save worked.
      const done = new Map();
      try {
        const ids = [...new Set(outbox(userId).filter(item => TICKS.has(item.name)).map(item => item.args.p_assignment_id))];
        if (ids.length) { const { data, error } = await host.client.from('assignment_progress').select('assignment_id,completed_at').in('assignment_id', ids); if (error) throw error; (data || []).forEach(row => done.set(row.assignment_id, Boolean(row.completed_at))); }
      } catch (error) { if (transient(error)) { soon(); return; } }
      for (const item of outbox(userId)) {
        if (!same()) return;
        const already = TICKS.has(item.name) && (done.get(item.args.p_assignment_id) || false) === (item.args.p_action === 'landed');
        if (!already) {
          let error = null;
          try { ({ error } = await host.client.rpc(item.name, item.args)); } catch (caught) { error = caught; }
          if (error && transient(error)) { soon(); break; }
          if (error) { console.warn('Saved trick was not accepted', item.label, error); failed.push(item.label); }
        }
        // Remove it only if the rider hasn't changed it again while it was sending.
        const now = read(userId);
        write(userId, { ...now, outbox: now.outbox.filter(entry => !(entry.key === item.key && entry.at === item.at)) });
        if (!failed.includes(item.label)) sent += 1;
        host.changed();
      }
      if (same() && (sent || failed.length)) host.sent(sent, [...new Set(failed)]);
      if (outbox(userId).length) soon();
    };
    sending = (navigator.locks?.request ? navigator.locks.request(`jkcrew-offline-${userId}`, { ifAvailable: true }, lock => lock ? run() : soon()) : run()).catch(error => { console.warn('Saved tricks will try again', error); soon(); }).finally(() => { sending = null; });
    return sending;
  }

  // ---- The saved list on screen ----
  // With no signal the app can't confirm the sign-in, so go by the one already on this phone.
  function savedFor() {
    try {
      const token = JSON.parse(localStorage.getItem(host.tokenKey) || 'null');
      const userId = token?.user?.id;
      const { sheet } = userId ? read(userId) : {};
      return sheet && sheet.userId === userId && sheet.tricks?.length && !weekOver(sheet) ? sheet : null;
    } catch { return null; }
  }
  function mount(element, { retry }) {
    const sheet = savedFor();
    if (!sheet || !element) return false;
    const userId = sheet.userId, wide = new Set(sheet.tricks.map(item => item.venue).filter(Boolean)).size > 1;
    const list = () => read(userId).outbox;
    const landed = trick => { const item = list().find(entry => entry.key === `${trick.id}:0`); return item ? item.args.p_action === 'landed' : trick.done; };
    const attempt = (trick, number) => { const item = list().find(entry => entry.key === `${trick.id}:${number}`); return item ? item.args.p_landed : trick.attempts?.[number] ?? null; };
    const waits = trick => list().some(entry => entry.key.startsWith(`${trick.id}:`));
    const row = trick => {
      const note = [wide ? trick.venue : '', trick.notes].filter(Boolean).join(' · '), tag = waits(trick) ? '<em>Waiting to send</em>' : '';
      if (trick.category === 'percentage') return `<li class="offline-attempts"><div><strong>${esc(trick.name)}</strong><small>${esc(note)}</small>${tag}</div><div class="offline-dots">${Array.from({ length: 10 }, (_, i) => { const value = attempt(trick, i + 1); return `<button type="button" class="${value === true ? 'yes' : value === false ? 'no' : ''}" data-offline-attempt="${esc(trick.id)}" data-number="${i + 1}" aria-label="Attempt ${i + 1}: ${value === true ? 'landed' : value === false ? 'missed' : 'not tried'}">${value === true ? '✓' : value === false ? '✕' : i + 1}</button>`; }).join('')}</div></li>`;
      const done = landed(trick);
      return `<li class="${done ? 'done' : ''}"><button type="button" class="offline-tick" data-offline-tick="${esc(trick.id)}" aria-pressed="${done}" aria-label="${done ? 'Untick' : 'Tick'} ${esc(trick.name)}">${done ? '✓' : ''}</button><div><strong>${esc(trick.name)}</strong><small>${esc(note)}</small>${tag}</div></li>`;
    };
    const draw = () => {
      const scroll = window.scrollY, groups = [...new Set(sheet.tricks.map(item => item.category))].filter(id => id !== 'daily'), daily = sheet.tricks.filter(item => item.category === 'daily'), waiting = list().length;
      element.innerHTML = `<div class="offline-sheet"><section class="offline-head"><h1>No signal</h1><p>Your trick list is saved on this phone. Keep ticking: everything sends by itself when you’re back online.</p><div><strong role="status">${waiting ? `${plural(waiting, 'change')} waiting to send` : 'Nothing waiting to send'}</strong><button type="button" class="secondary-btn" data-offline-retry>Try again</button></div></section>
        ${groups.map(id => `<section class="offline-group"><h2>${esc(sheet.labels?.[id] || id)}</h2><ul>${sheet.tricks.filter(item => item.category === id).map(row).join('')}</ul></section>`).join('')}
        ${groups.length ? '' : '<section class="offline-group"><p>Only Daily Tricks are on your list this week.</p></section>'}
        ${daily.length ? `<section class="offline-group"><h2>Daily Tricks</h2><p>These need signal, because your time is recorded. Here’s the list to ride from.</p><ul class="offline-daily">${daily.map(item => `<li><strong>${esc(item.name)}</strong>${item.notes ? `<small>${esc(item.notes)}</small>` : ''}</li>`).join('')}</ul></section>` : ''}</div>`;
      element.querySelector('[data-offline-retry]').addEventListener('click', event => { event.currentTarget.disabled = true; retry(); });
      element.querySelectorAll('[data-offline-tick]').forEach(button => button.addEventListener('click', () => {
        const trick = sheet.tricks.find(item => item.id === button.dataset.offlineTick);
        const name = trick.category === 'lines' ? 'record_line_action_at_venue' : trick.category === 'other' ? 'record_other_try_action' : 'record_assignment_action_at_venue';
        save(name, { p_assignment_id: trick.id, p_action: landed(trick) ? 'unlanded' : 'landed', ...(trick.category === 'other' ? {} : { p_venue: sheet.venue || trick.venue || '' }) }, `[data-offline-tick="${CSS.escape(trick.id)}"]`);
      }));
      element.querySelectorAll('[data-offline-attempt]').forEach(button => button.addEventListener('click', () => {
        const trick = sheet.tricks.find(item => item.id === button.dataset.offlineAttempt), number = Number(button.dataset.number), value = attempt(trick, number);
        save(ATTEMPT, { p_assignment_id: trick.id, p_attempt_number: number, p_landed: value === null ? true : value === true ? false : null, p_venue: sheet.venue || trick.venue || '' }, `[data-offline-attempt="${CSS.escape(trick.id)}"][data-number="${number}"]`);
      }));
      window.scrollTo({ top: scroll, behavior: 'instant' });
    };
    const save = (name, args, focus) => {
      const ok = queue(name, args, userId);
      draw();
      element.querySelector(focus)?.focus({ preventScroll: true });
      if (!ok) element.querySelector('[role=status]').textContent = weekOver(sheet) ? 'This week has finished. Reconnect for your new list.' : 'This phone is out of space, so that didn’t save.';
    };
    draw();
    return true;
  }

  function setup(options) {
    host = { ...host, ...options };
    window.addEventListener('online', () => void send());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void send(); });
  }
  window.JKCOffline = { setup, saveSheet, clearSheet, queue, waitingFor, attemptsFor, count: () => outbox().length, send, savedFor, mount };
})();
