/* Extra rows on Profile & settings: devices, team settings, video review defaults,
   backup downloads, help and privacy. Each one loads only when its row is opened. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const unwrap = ({ data, error }) => { if (error) throw error; return data; };
  const say = (error, fallback) => /fetch|network|timed out|timeout|connection/i.test(`${error?.message || ''}`) ? 'Connection problem. Check your internet and try again.' : fallback;
  const status = '<p class="extras-message" role="status" aria-live="polite"></p>';

  async function busy(button, message, action, fallback) {
    if (button.disabled) return;
    button.disabled = true; message.textContent = '';
    try { await action(); } catch (error) { console.warn(fallback, error); if (message.isConnected) message.textContent = say(error, fallback); }
    finally { button.disabled = false; }
  }

  // ---- Your devices ----
  function deviceName(agent = '') {
    const device = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? (/Mobile/.test(agent) ? 'Android phone' : 'Android tablet') : /Macintosh/.test(agent) ? 'Mac' : /Windows/.test(agent) ? 'Windows computer' : /CrOS/.test(agent) ? 'Chromebook' : 'Another device';
    const browser = /Edg\//.test(agent) ? 'Edge' : /CriOS|Chrome\//.test(agent) ? 'Chrome' : /FxiOS|Firefox/.test(agent) ? 'Firefox' : /Safari|AppleWebKit/.test(agent) ? 'Safari' : '';
    return browser ? `${device} · ${browser}` : device;
  }
  function ago(value, now = Date.now()) {
    const minutes = Math.floor((now - new Date(value).getTime()) / 60000);
    if (!Number.isFinite(minutes)) return 'Unknown';
    if (minutes < 60) return 'Used in the last hour';
    if (minutes < 1440) return `Used ${Math.floor(minutes / 60)} hour${minutes < 120 ? '' : 's'} ago`;
    const days = Math.floor(minutes / 1440);
    return `Used ${days} day${days === 1 ? '' : 's'} ago`;
  }
  async function devices(element, ctx) {
    const list = unwrap(await ctx.client.rpc('get_my_devices')) || [];
    if (!element.isConnected) return;
    const others = list.filter(item => !item.current).length;
    element.innerHTML = `<ul class="extras-list">${list.map(item => `<li><span><strong>${esc(deviceName(item.agent))}</strong><small>${item.current ? 'This device' : esc(ago(item.last))}</small></span></li>`).join('')}</ul>${others ? `<button class="secondary-btn wide" type="button">Sign out everywhere else</button>` : '<p class="extras-note">You’re only signed in here.</p>'}${status}`;
    element.querySelector('button')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      if (!await ctx.confirm(`You’ll stay signed in here. ${others === 1 ? 'The other device' : `The other ${others} sign-ins`} will need to sign in again. It can take up to an hour to reach them.`, { title: 'Sign out everywhere else?', confirmLabel: 'Sign out the others' })) return;
      await busy(button, element.querySelector('.extras-message'), async () => {
        unwrap(await ctx.client.auth.signOut({ scope: 'others' }));
        ctx.notify('Signed out everywhere else.');
        await devices(element, ctx);
      }, 'That didn’t work. Please try again.');
    });
  }

  // ---- Team settings (the head coach's own team) ----
  async function team(element, ctx) {
    const rows = unwrap(await ctx.client.from('coach_teams').select('id,name,timezone,rider_levels').eq('coach_id', ctx.userId).eq('status', 'active').order('created_at').limit(1)) || [];
    if (!element.isConnected) return;
    const mine = rows[0];
    if (!mine) { element.innerHTML = '<p class="extras-note">Your head coach looks after these.</p>'; return; }
    const levels = Array.isArray(mine.rider_levels) && mine.rider_levels.length ? mine.rider_levels : ctx.defaultLevels;
    const zone = mine.timezone || 'Australia/Brisbane';
    const zones = ctx.zones.some(([id]) => id === zone) ? ctx.zones : [[zone, zone.split('/').pop().replace(/_/g, ' ')], ...ctx.zones];
    element.innerHTML = `<form class="extras-form">
      <div class="field"><label for="team-name">Team name</label><input id="team-name" name="name" maxlength="80" required value="${esc(mine.name)}"></div>
      <div class="field"><label for="team-zone">Team time zone</label><select id="team-zone" name="zone">${zones.map(([id, label]) => `<option value="${esc(id)}"${id === zone ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select><small class="field-hint">Your team’s days and weekly lists run on this clock.</small></div>
      <div class="field"><label for="team-levels">Rider levels, best first</label><textarea id="team-levels" name="levels" rows="${Math.min(8, levels.length + 1)}">${esc(levels.join('\n'))}</textarea><small class="field-hint">One on each line, up to 8.</small></div>
      <fieldset><legend>Group names</legend>${ctx.groups().map(group => `<label><span>${esc(group.original || 'Your group')}</span><input data-group="${esc(group.id)}" data-custom="${group.custom}" maxlength="30" value="${esc(group.label)}"></label>`).join('')}<small class="field-hint">Add or remove groups on the Riders page.</small></fieldset>
      <button class="primary-btn wide" type="submit">Save team settings</button>${status}</form>`;
    const form = element.querySelector('form'), message = element.querySelector('.extras-message');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const name = form.elements.name.value.trim(), nextZone = form.elements.zone.value;
      const nextLevels = [...new Set(form.elements.levels.value.split(/[\n,]/).map(level => level.trim().slice(0, 40)).filter(Boolean))];
      const groups = [...form.querySelectorAll('[data-group]')].filter(input => input.value.trim() !== input.defaultValue);
      if (!name) { message.textContent = 'Give your team a name.'; return; }
      if (!nextLevels.length || nextLevels.length > 8) { message.textContent = 'Enter between 1 and 8 rider levels.'; return; }
      if (groups.some(input => input.dataset.custom === 'true' && !input.value.trim())) { message.textContent = 'Give each of your own groups a name.'; return; }
      if (nextZone !== zone && !await ctx.confirm('Today, this week and the weekly lists will move to the new clock for your whole team.', { title: 'Change the team time zone?', confirmLabel: 'Change it' })) return;
      await busy(form.querySelector('[type=submit]'), message, async () => {
        const changes = {};
        if (name !== mine.name) changes.name = name;
        if (nextZone !== zone) changes.timezone = nextZone;
        if (nextLevels.join('\n') !== levels.join('\n')) changes.rider_levels = nextLevels;
        if (Object.keys(changes).length) {
          const saved = unwrap(await ctx.client.from('coach_teams').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', mine.id).eq('coach_id', ctx.userId).select('id'));
          if (!saved?.length) throw new Error('Nothing saved');
        }
        for (const input of groups) await ctx.saveGroup(input.dataset.group, input.value.trim(), input.dataset.custom === 'true');
        if (Object.keys(changes).length || groups.length) await ctx.reloadTeam();
        ctx.notify('Team settings saved.');
        if (element.isConnected) await team(element, ctx);
      }, 'Some of that didn’t save. Please check it and try again.');
    });
  }

  // ---- Video review defaults (this device) ----
  const reviewKey = userId => `jkcrew-review-defaults:${userId}`;
  const SPEEDS = [[1, 'Normal'], [0.5, 'Half speed'], [0.25, 'Quarter speed'], [0.125, 'Super slow']];
  function reviewDefaults(userId) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(reviewKey(userId)) || '{}') || {}; } catch { /* private mode */ }
    return { order: saved.order === 'new' ? 'new' : 'old', speed: SPEEDS.some(([speed]) => speed === saved.speed) ? saved.speed : 1 };
  }
  function review(element, ctx) {
    const now = reviewDefaults(ctx.userId);
    element.innerHTML = `<div class="extras-form"><div class="field"><label for="review-order">Clips waiting on you</label><select id="review-order"><option value="old"${now.order === 'old' ? ' selected' : ''}>Oldest first</option><option value="new"${now.order === 'new' ? ' selected' : ''}>Newest first</option></select></div>
      <div class="field"><label for="review-speed">Clips open at</label><select id="review-speed">${SPEEDS.map(([speed, label]) => `<option value="${speed}"${speed === now.speed ? ' selected' : ''}>${label}</option>`).join('')}</select></div><p class="extras-note">Saved on this device.</p></div>`;
    element.querySelectorAll('select').forEach(select => select.addEventListener('change', () => {
      try { localStorage.setItem(reviewKey(ctx.userId), JSON.stringify({ order: element.querySelector('#review-order').value, speed: Number(element.querySelector('#review-speed').value) })); ctx.notify('Saved.'); }
      catch { ctx.notify('This browser can’t save that.', 'error'); }
    }));
  }

  // ---- Backup ----
  // A leading = + - @ could run as a formula when the file is opened, so those cells start with an apostrophe.
  const cell = value => { let text = String(value ?? '').replace(/\r?\n/g, ' '); if (/^[=+\-@\t]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`; return /[",]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text; };
  const csv = rows => `\ufeff${rows.map(row => row.map(cell).join(',')).join('\r\n')}\r\n`;
  async function saveFile(name, text) {
    const file = new File([text], name, { type: 'text/csv' });
    // On an installed iPhone app a download link does nothing, so use the share sheet.
    if (/iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return true; }
        catch (error) { if (error?.name === 'AbortError') return false; if (error?.name !== 'NotAllowedError') throw error; return 'tap'; }
      }
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return true;
  }
  function backup(element, ctx) {
    const kinds = { riders: 'Riders', attendance: 'Attendance', points: 'Points' }, ready = {};
    element.innerHTML = `<p class="extras-note">Spreadsheets you can open in Excel, Numbers or Google Sheets. Injury and medical notes are left out on purpose.</p><div class="extras-buttons">${Object.entries(kinds).map(([id, label]) => `<button class="secondary-btn" type="button" data-backup="${id}">${label}</button>`).join('')}</div>${status}<p class="extras-note">These files have your riders’ details in them, so keep them somewhere private.</p>`;
    const message = element.querySelector('.extras-message');
    element.querySelectorAll('[data-backup]').forEach(button => button.addEventListener('click', () => busy(button, message, async () => {
      const id = button.dataset.backup;
      if (!ready[id]) { message.textContent = 'Getting your file ready…'; ready[id] = csv(await ctx.backupRows(id)); }
      const done = await saveFile(`JKC ${kinds[id]} ${ctx.today()}.csv`, ready[id]);
      message.textContent = done === 'tap' ? 'Ready. Tap it once more to save.' : done ? `${kinds[id]} saved.` : '';
      if (done === true) delete ready[id];
    }, 'That file couldn’t be made. Please try again.')));
  }

  // ---- Help and privacy ----
  function help(element, ctx) {
    const body = `\n\n\nApp version ${ctx.version}, ${deviceName(navigator.userAgent)}`;
    element.innerHTML = `<div class="extras-links"><a href="mailto:info@jkcoaching.com.au?subject=${encodeURIComponent('Help with the JKC app')}&body=${encodeURIComponent(body)}">Email JK Coaching</a><a href="privacy.html" target="_blank" rel="noopener">Privacy policy</a></div>${ctx.role === 'athlete' ? '<p class="extras-note">Your coach can see which days you open the app and what you log. They can’t see what you look at.</p>' : ''}<p class="extras-note">Version ${esc(ctx.version)}</p>`;
  }

  const SECTIONS = { devices, team, review, backup, help };
  async function open(id, element, ctx) {
    if (!element || !SECTIONS[id] || element.dataset.loaded) return;
    element.dataset.loaded = '1';
    element.innerHTML = '<p class="extras-note" role="status">Loading…</p>';
    try { await SECTIONS[id](element, ctx); }
    catch (error) {
      console.warn(`Settings section ${id} unavailable`, error);
      if (!element.isConnected) return;
      delete element.dataset.loaded;
      element.innerHTML = `<p class="extras-note">${esc(say(error, 'This couldn’t load.'))}</p><button class="secondary-btn" type="button">Try again</button>`;
      element.querySelector('button').addEventListener('click', () => void open(id, element, ctx));
    }
  }
  window.JKCSettingsExtras = { open, reviewDefaults, deviceName, csv };
})();
