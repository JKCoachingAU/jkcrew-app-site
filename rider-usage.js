/* Coach page: which riders used the app each week. The database only answers a
   coach, and only about their own team (see rider_usage_and_devices). */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'], FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const date = value => new Date(`${value}T00:00:00Z`);
  const add = (value, days) => { const d = date(value); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  const short = value => date(value).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function lastOpen(value, now = Date.now()) {
    if (!value) return 'Never opened the app';
    const days = Math.floor((now - new Date(value).getTime()) / 864e5);
    return days < 1 ? 'Last opened today' : days === 1 ? 'Last opened yesterday' : days < 60 ? `Last opened ${days} days ago` : `Last opened ${Math.floor(days / 30)} months ago`;
  }
  function did(rider) {
    return [[rider.rides, 'session'], [rider.tricks, 'trick'], [rider.clips, 'clip'], [rider.chats, 'message']].filter(([n]) => Number(n) > 0).map(([n, word]) => plural(Number(n), word)).join(' · ');
  }
  function rowHtml(rider, data) {
    const upTo = data.week_start === data.this_week ? Math.round((date(data.today) - date(data.week_start)) / 864e5) : 6;
    const days = (rider.days || []).map((level, index) => `<i class="${level === 2 ? 'on' : level === 1 ? 'logged' : index > upTo ? 'later' : ''}">${DAYS[index]}</i>`).join('');
    const spoken = (rider.days || []).map((level, index) => level ? FULL[index] : '').filter(Boolean).join(', ');
    const change = Number(rider.active_days) - Number(rider.prev_days), complete = data.week_start !== data.this_week;
    const detail = did(rider) || (data.week_start === data.this_week ? lastOpen(rider.last_open) : 'Nothing logged');
    return `<button class="usage-row" type="button" data-usage-rider="${esc(rider.id)}"><span class="usage-who"><strong>${esc(rider.name)}</strong><small>${esc(detail)}</small></span><span class="usage-days" role="img" aria-label="${spoken ? `Active ${spoken}` : 'No active days'}">${days}</span><span class="usage-count"><b>${Number(rider.active_days)}</b><small>${complete && change ? `${change > 0 ? '▲' : '▼'} ${Math.abs(change)}` : Number(rider.active_days) === 1 ? 'day' : 'days'}</small></span></button>`;
  }

  async function mount({ element, client, isCurrent = () => true, openRider = () => {} }) {
    let week = null, loading = 0;
    const load = async () => {
      const turn = ++loading;
      element.setAttribute('aria-busy', 'true');
      let data;
      try { const result = await client.rpc('get_team_app_usage', { p_week: week }); if (result.error) throw result.error; data = result.data; }
      catch (error) {
        console.warn('Rider usage unavailable', error);
        if (turn !== loading || !element.isConnected || !isCurrent()) return;
        element.removeAttribute('aria-busy');
        element.innerHTML = '<section class="panel"><p class="usage-note">Rider usage couldn’t load. Check your connection and try again.</p><button class="secondary-btn" type="button">Try again</button></section>';
        element.querySelector('button').addEventListener('click', load);
        return;
      }
      if (turn !== loading || !element.isConnected || !isCurrent()) return;
      element.removeAttribute('aria-busy');
      draw(data);
    };
    const draw = data => {
      const riders = data.riders || [], here = riders.filter(r => Number(r.active_days) > 0), away = riders.filter(r => !Number(r.active_days) && r.away), quiet = riders.filter(r => !Number(r.active_days) && !r.away);
      quiet.sort((a, b) => new Date(a.last_open || 0) - new Date(b.last_open || 0));
      const now = data.week_start === data.this_week, weeks = data.weeks || [], most = Math.max(1, riders.length);
      // Before the daily log began, only things a rider logged can show.
      const early = !data.since || data.since > add(data.week_start, 6), partly = !early && data.since > data.week_start;
      const group = (title, list, note = '') => list.length ? `<section class="panel usage-group"><h2>${title} <span>${list.length}</span></h2>${note ? `<p class="usage-note">${note}</p>` : ''}${list.map(r => rowHtml(r, data)).join('')}</section>` : '';
      element.innerHTML = `<section class="panel usage-summary"><div class="usage-week"><button class="secondary-btn" type="button" data-usage-back aria-label="Week before"${data.week_start <= add(data.this_week, -364) ? ' disabled' : ''}>‹</button><div><strong>${now ? 'This week' : data.week_start === add(data.this_week, -7) ? 'Last week' : `Week of ${short(data.week_start)}`}</strong><small>${short(data.week_start)} – ${short(add(data.week_start, 6))}</small></div><button class="secondary-btn" type="button" data-usage-next aria-label="Week after"${now ? ' disabled' : ''}>›</button></div>
        <div class="usage-hero"><b>${here.length}</b><span>of ${plural(riders.length, 'rider')}<br>active${now ? ' so far' : ''}</span></div>
        <div class="usage-chart" role="img" aria-label="Active riders each week: ${weeks.map(w => `${short(w.week)}, ${w.active}`).join('; ')}">${weeks.map((w, i) => `<div${i === weeks.length - 1 ? ' class="current"' : ''}><b>${w.active}</b><i style="height:${Math.max(3, Math.round(Number(w.active) / most * 56))}px"></i><small>${date(w.week).getUTCDate()}/${date(w.week).getUTCMonth() + 1}</small></div>`).join('')}</div></section>
        ${early || partly ? `<p class="usage-note">${data.since ? `App opens are counted from ${short(data.since)}.` : 'App opens are counted from now on.'} ${early ? 'This week only shows days something was logged.' : ''}</p>` : ''}
        ${riders.length ? '' : '<section class="panel"><p class="usage-note">Add riders to your team to see their usage.</p></section>'}
        ${group(now ? 'Quiet this week' : 'Quiet that week', quiet)}${group('Active', here)}${group('Resting', away, 'Injured or paused, so a quiet week is fine.')}
        ${riders.length ? '<p class="usage-key"><span><i class="on"></i>Opened the app</span><span><i class="logged"></i>Something was logged, by them or by you</span></p>' : ''}`;
      element.querySelector('[data-usage-back]').addEventListener('click', () => { week = add(data.week_start, -7); void load(); });
      element.querySelector('[data-usage-next]').addEventListener('click', () => { week = add(data.week_start, 7); void load(); });
      element.querySelectorAll('[data-usage-rider]').forEach(button => button.addEventListener('click', () => openRider(button.dataset.usageRider)));
    };
    element.innerHTML = '<p class="usage-note" role="status">Loading…</p>';
    await load();
  }
  window.JKCRiderUsage = { mount, lastOpen };
})();
