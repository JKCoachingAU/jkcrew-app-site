/* Coach page: every rider's term report, filled in from the app week by week.
   The coach can add ratings and words, then export one report or all of them. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
  const day = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  // Queensland state school terms (education.qld.gov.au). A coach can change any of them.
  const TERMS = {
    '2026-t3': ['2026-07-13', '2026-09-18'], '2026-t4': ['2026-10-06', '2026-12-11'],
    '2027-t1': ['2027-01-27', '2027-03-25'], '2027-t2': ['2027-04-12', '2027-06-25'], '2027-t3': ['2027-07-12', '2027-09-17'], '2027-t4': ['2027-10-05', '2027-12-10'],
    '2028-t1': ['2028-01-24', '2028-03-31'], '2028-t2': ['2028-04-18', '2028-06-23'], '2028-t3': ['2028-07-10', '2028-09-15'], '2028-t4': ['2028-10-03', '2028-12-08'],
  };
  const RATINGS = { speed: 'Speed and flow', level: 'Trick level', air: 'Aerial awareness', pressure: 'Consistency under pressure', effort: 'Effort', attitude: 'Coachability and attitude', communication: 'Communication', diversity: 'Trick diversity' };
  const termLabel = key => `Term ${key.slice(-1)} ${key.slice(0, 4)}`;
  const lines = value => String(value || '').split('\n').map(line => line.trim()).filter(Boolean);
  const list = items => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  const logged = rider => Number(rider.days) > 0;

  // Facts only. Opinions are left for the coach to write.
  function draftNote(rider, name, label, next, fresh) {
    const first = name.split(/\s+/)[0], best = (rider.trust || [])[0];
    if (!logged(rider)) return '';
    return [
      `${first}. ${plural(rider.days, 'training day')} and ${plural(rider.landings, 'landed trick')} logged in ${label.replace(/ \d{4}$/, '')}.`,
      fresh.length ? `New this term: ${list(fresh.slice(0, 5))}${fresh.length > 5 ? `, plus ${fresh.length - 5} more` : ''}.` : '',
      best && best.hits / best.tries >= .8 ? `Your most reliable trick was ${best.trick}, landed ${best.hits} out of ${best.tries}.` : '',
      next.length ? `Next up: ${list(next.slice(0, 4))}.` : '',
    ].filter(Boolean).join('\n');
  }
  // What the coach typed wins. Anything left alone comes from the app or carries over from their last report.
  function fill(rider, data, signature) {
    const own = rider.coach || {}, before = rider.before || {}, label = termLabel(data.term), pick = (key, fallback) => own[key] === undefined ? fallback : own[key];
    const name = pick('name', rider.name), fresh = pick('fresh', rider.fresh || []), next = pick('next', rider.todo || []);
    return {
      v: 1, name, term: data.term, termLabel: label, from: data.from, to: data.to, finished: data.today > data.to, coachName: signature,
      days: Number(rider.days), landings: Number(rider.landings), hits: Number(rider.hits), tries: Number(rider.tries), weeks: data.today < data.from ? rider.weeks || [] : (rider.weeks || []).filter(week => week.week <= data.today),
      fresh, next, trust: (rider.trust || []).filter(item => item.hits / item.tries >= .6), ratings: pick('ratings', before.ratings || {}), ratingsBefore: before.ratings || {},
      strengths: pick('strengths', before.strengths || []), building: pick('building', before.building || []), focus: pick('focus', before.focus || []),
      note: pick('note', draftNote(rider, name, label, next, fresh)),
    };
  }
  const fileName = report => `${report.name} JKC ${report.termLabel} Report.pdf`.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();

  const loaded = {};
  const script = src => loaded[src] ||= new Promise((resolve, reject) => { const el = Object.assign(document.createElement('script'), { src, onload: resolve, onerror: () => { delete loaded[src]; el.remove(); reject(new Error('The report maker couldn’t load. Check your connection and try again.')); } }); document.head.append(el); });
  const maker = version => Promise.all([script('vendor/jspdf-4.2.1.min.js'), script('vendor/report-kit.js'), script(`term-report-pdf.js?v=${version}`)]);
  async function photos(client, ids) {
    const out = {};
    for (let i = 0; i < ids.length; i += 12) {
      const { data } = await client.from('profiles').select('id,avatar').in('id', ids.slice(i, i + 12));
      await Promise.all((data || []).map(async row => { const url = row.avatar?.dataUrl; if (/^data:image\//.test(url || '')) try { out[row.id] = await jpeg(url); } catch { /* No photo is fine. */ } }));
    }
    return out;
  }
  const jpeg = url => new Promise((resolve, reject) => { const image = new Image(); image.onload = () => { const canvas = document.createElement('canvas'), size = Math.min(image.width, image.height); if (!size) return reject(); canvas.width = canvas.height = size; canvas.getContext('2d').drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, size, size); resolve(canvas.toDataURL('image/jpeg', .9)); }; image.onerror = reject; image.src = url; });
  async function saveFile(file) {
    // On an installed iPhone app a download link does nothing, so use the share sheet.
    if (/iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return true; }
        catch (error) { if (error?.name === 'AbortError') return false; if (error?.name !== 'NotAllowedError') throw error; return 'tap'; }
      }
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return true;
  }

  async function mount({ element, client, version, signature, isCurrent = () => true, notify = () => {} }) {
    let setup, data, term = '', open = '', turn = 0, dirty = false;
    const rpc = async (name, args) => { const { data: out, error } = await client.rpc(name, args); if (error) throw error; return out; };
    const dates = key => { const own = setup.terms?.[key]; return own ? [own.from, own.to] : TERMS[key]; };
    const live = () => element.isConnected && isCurrent();
    const keys = () => [...new Set([...Object.keys(TERMS), ...Object.keys(setup.terms || {}), ...(setup.saved || []).map(row => row.term)])].filter(key => dates(key) && dates(key)[0] <= `${Number(setup.today.slice(0, 4)) + (setup.today.slice(5, 7) >= '12' ? 1 : 0)}-12-31`).sort();
    const failed = (retry, error) => { console.warn('Reports unavailable', error); if (!live()) return; element.innerHTML = '<section class="panel"><p class="reports-note">Reports couldn’t load. Check your connection and try again.</p><button class="secondary-btn" type="button">Try again</button></section>'; element.querySelector('button').addEventListener('click', retry); };
    const leave = () => !dirty || window.confirm('You have changes that aren’t saved. Leave them?');

    async function load() {
      const mine = ++turn; element.setAttribute('aria-busy', 'true');
      try {
        setup ||= await rpc('get_report_terms', {});
        // Between terms, stay on the one that just finished: that's when reports go out.
        term ||= keys().filter(key => dates(key)[0] <= setup.today).pop() || keys()[0];
        const [from, to] = dates(term), fresh = await rpc('get_term_reports', { p_term: term, p_from: from, p_to: to });
        if (mine !== turn || !live()) return;
        data = fresh; element.removeAttribute('aria-busy'); draw();
      } catch (error) { if (mine === turn) { element.removeAttribute('aria-busy'); failed(load, error); } }
    }
    const progress = () => { const weeks = data.riders[0]?.weeks || [], at = weeks.filter(w => w.week <= data.today).length; return data.today < data.from ? `Starts ${day(data.from)}` : data.today > data.to ? `Finished ${day(data.to)}` : `Week ${at} of ${weeks.length}`; };
    function summary(rider) { return logged(rider) ? [plural(rider.days, 'training day'), plural(rider.landings, 'landing'), rider.fresh.length ? plural(rider.fresh.length, 'new trick') : ''].filter(Boolean).join(' · ') : 'Nothing logged this term'; }
    function bars(rider) { const top = Math.max(1, ...rider.weeks.map(w => w.landings)); return `<span class="reports-bars" aria-hidden="true">${rider.weeks.map(w => `<i class="${w.landings ? 'on' : ''}" style="height:${w.landings ? Math.max(18, Math.round(w.landings / top * 100)) : 8}%"></i>`).join('')}</span>`; }

    function draw() {
      if (open) { const rider = data.riders.find(r => r.id === open); if (rider) return drawRider(rider); open = ''; }
      dirty = false;
      const riders = data.riders, active = riders.filter(logged), quiet = riders.filter(r => !logged(r)), rated = active.filter(r => Object.keys(r.coach?.ratings || r.before?.ratings || {}).length).length, done = riders.filter(r => r.saved_at).length;
      const row = r => `<button class="reports-row" type="button" data-report-open="${esc(r.id)}"><span><strong>${esc(r.coach?.name || r.name)}</strong><small>${esc(summary(r))}</small></span>${bars(r)}<em>${r.saved_at ? 'Saved' : ''}</em></button>`;
      element.innerHTML = `<section class="panel reports-top"><div class="reports-term"><label for="reports-term">Term</label><select id="reports-term">${keys().slice().reverse().map(key => `<option value="${key}"${key === term ? ' selected' : ''}>${termLabel(key)}</option>`).join('')}</select><p>${esc(progress())}<br>${day(data.from)} to ${day(data.to)}</p></div>
          <div class="reports-export"><p class="reports-note">${active.length ? `${plural(active.length, 'report')} filled in${rated < active.length ? `. ${rated ? `${active.length - rated} still need` : 'None have'} your ratings${rated ? '' : ' yet'}, so that page is left out` : ''}.` : data.today < data.from ? 'Reports fill in by themselves once the term starts.' : 'Nothing has been logged this term yet.'}</p><button class="primary-btn" type="button" data-report-all${active.length ? '' : ' disabled'}>Export all reports</button></div>
          <details class="reports-dates"><summary>Change term dates</summary><form><label>First day<input type="date" name="from" value="${data.from}" required></label><label>Last day<input type="date" name="to" value="${data.to}" required></label><button class="secondary-btn" type="submit">Save dates</button></form></details></section>
        ${active.length ? `<section class="panel reports-list"><h2>Riders <span>${active.length}</span></h2>${done ? `<p class="reports-note">${done} saved. Open a rider to download theirs again.</p>` : ''}${active.map(row).join('')}</section>` : ''}
        ${quiet.length ? `<details class="panel reports-list"><summary><h2>Nothing logged <span>${quiet.length}</span></h2></summary><p class="reports-note">Export all skips these riders. You can still open one and write a report yourself.</p>${quiet.map(row).join('')}</details>` : ''}`;
      element.querySelector('#reports-term').addEventListener('change', event => { term = event.currentTarget.value; void load(); });
      element.querySelectorAll('[data-report-open]').forEach(button => button.addEventListener('click', () => { open = button.dataset.reportOpen; draw(); window.scrollTo({ top: 0, behavior: 'instant' }); element.querySelector('[data-report-back]')?.focus({ preventScroll: true }); }));
      element.querySelector('[data-report-all]').addEventListener('click', event => exportAll(event.currentTarget, active));
      element.querySelector('.reports-dates form').addEventListener('submit', async event => {
        event.preventDefault(); const form = event.currentTarget, from = form.from.value, to = form.to.value, button = form.querySelector('button');
        const length = (new Date(to) - new Date(from)) / 864e5;
        if (!(length > 0 && length <= 200)) return notify('The last day needs to be after the first day, and within about six months.', 'error');
        button.disabled = true;
        try { await rpc('set_report_term', { p_term: term, p_from: from, p_to: to }); setup.terms = { ...setup.terms, [term]: { from, to } }; notify('Term dates saved.'); await load(); }
        catch (error) { console.warn(error); button.disabled = false; notify('The dates couldn’t be saved. Try again.', 'error'); }
      });
    }

    function drawRider(rider) {
      const report = fill(rider, data, signature()), area = (name, label, hint, value, rows) => `<label class="reports-field"><span>${label}</span>${hint ? `<small>${hint}</small>` : ''}<textarea name="${name}" rows="${rows}" maxlength="3000">${esc(value)}</textarea></label>`;
      const carried = !rider.coach?.ratings && rider.before?.ratings && Object.keys(rider.before.ratings).length;
      element.innerHTML = `<button class="secondary-btn reports-back" type="button" data-report-back>‹ All reports</button>
        <section class="panel reports-rider"><h2>${esc(report.name)}</h2><p class="reports-note">${termLabel(term)} · ${esc(progress())}${rider.saved_at ? ` · Saved ${new Date(rider.saved_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}` : ''}</p>
          <dl><div><dt>Training days</dt><dd>${rider.days}</dd></div><div><dt>Landings</dt><dd>${rider.landings}</dd></div><div><dt>New tricks</dt><dd data-fresh-count>${report.fresh.length}</dd></div><div><dt>Percentage tricks</dt><dd>${rider.tries ? `${Math.round(rider.hits / rider.tries * 100)}%` : '–'}</dd></div></dl>
          <div class="reports-weeks" role="img" aria-label="Landed tricks each week: ${rider.weeks.map(w => `${day(w.week)}, ${w.landings}`).join('; ')}">${rider.weeks.map(w => `<div><b>${w.landings || ''}</b><i class="${w.landings ? 'on' : ''}" style="height:${w.landings ? Math.max(4, Math.round(w.landings / Math.max(1, ...rider.weeks.map(x => x.landings)) * 74)) : 2}px"></i><small>${day(w.week)}</small></div>`).join('')}</div>
          <p class="reports-note">These numbers fill in by themselves as tricks are logged.</p></section>
        <form class="panel reports-form"><h2>Your part</h2><p class="reports-note">All optional. Anything left empty is left out of the report.</p>
          <label class="reports-field"><span>Name on the report</span><input name="name" maxlength="80" value="${esc(report.name)}"></label>
          <fieldset><legend>Ratings out of 5</legend>${carried ? `<p class="reports-note">Carried over from ${termLabel(rider.before.term)}. Change any that have moved.</p>` : ''}${Object.entries(RATINGS).map(([key, label]) => `<label class="reports-rating"><span>${label}</span><select name="rating-${key}"><option value="">–</option>${Array.from({ length: 9 }, (_, i) => 1 + i / 2).map(score => `<option value="${score}"${Number(report.ratings[key]) === score ? ' selected' : ''}>${score}</option>`).join('')}</select></label>`).join('')}</fieldset>
          ${area('strengths', 'Strengths', 'One per line', report.strengths.join('\n'), 4)}${area('building', 'Still building', 'One per line', report.building.join('\n'), 4)}
          ${area('fresh', 'New tricks', 'From the app. One per line, so fix a name or remove one.', report.fresh.join('\n'), Math.min(8, Math.max(3, report.fresh.length)))}${area('next', 'Tricks to work towards', 'On their list this term and not landed yet. One per line.', report.next.join('\n'), 5)}
          ${area('focus', 'The focus', 'One per line, like “Full effort: every session, start to finish”', report.focus.join('\n'), 4)}${area('note', 'Your message', rider.coach?.note === undefined && report.note ? 'Started from their numbers. Add your own words before it goes out.' : '', report.note, 7)}
          <div class="reports-actions"><button class="primary-btn" type="button" data-report-export>Export report</button><button class="secondary-btn" type="submit">Save</button>${rider.saved_at ? '<button class="secondary-btn" type="button" data-report-again>Download saved copy</button>' : ''}</div></form>`;
      const form = element.querySelector('.reports-form');
      form.addEventListener('input', () => { dirty = true; });
      // Keep only what differs from the automatic version, so untouched parts keep filling in.
      const typed = () => {
        const auto = fill({ ...rider, coach: {} }, data, signature()), out = {}, ratings = Object.fromEntries(Object.keys(RATINGS).map(key => [key, Number(form[`rating-${key}`].value)]).filter(([, score]) => score));
        const put = (key, value, was) => { if (JSON.stringify(value) !== JSON.stringify(was)) out[key] = value; };
        // Ratings and comments are always stored, so next term can start from them.
        if (Object.keys(ratings).length || Object.keys(auto.ratings).length) out.ratings = ratings;
        for (const key of ['strengths', 'building', 'focus']) { const value = lines(form[key].value); if (value.length || auto[key].length) out[key] = value; }
        const name = form.name.value.trim() || rider.name; put('name', name, rider.name); put('fresh', lines(form.fresh.value), auto.fresh); put('next', lines(form.next.value), auto.next);
        // The starter message is rebuilt from the numbers, so compare it with the same one.
        const note = form.note.value.replace(/\r/g, '').trim(), starter = fill({ ...rider, coach: { ...out, note: undefined } }, data, signature()).note;
        if (note !== starter && !(note === report.note && rider.coach?.note === undefined)) out.note = note;
        return out;
      };
      element.querySelector('[data-report-back]').addEventListener('click', () => { if (!leave()) return; dirty = false; const from = open; open = ''; draw(); const back = element.querySelector(`[data-report-open="${CSS.escape(from)}"]`); back?.focus({ preventScroll: true }); back?.scrollIntoView({ block: 'center' }); });
      form.addEventListener('submit', async event => {
        event.preventDefault(); const button = event.submitter || form.querySelector('[type=submit]'), coach = typed(); button.disabled = true;
        try { await rpc('save_term_report', { p_athlete: rider.id, p_term: term, p_coach: coach }); rider.coach = coach; dirty = false; notify('Report saved.'); if (live() && open === rider.id) drawRider(rider); }
        catch (error) { console.warn(error); button.disabled = false; notify('The report couldn’t be saved. Your words are still here, so try again.', 'error'); }
      });
      form.querySelector('[data-report-export]').addEventListener('click', event => work(event.currentTarget, async () => {
        const coach = typed(), finished = fill({ ...rider, coach }, data, signature()); await maker(version);
        const photo = (await photos(client, [rider.id]))[rider.id] || '', pdf = window.JKCTermReportPdf.build(finished, photo);
        rider.saved_at = await rpc('save_term_report', { p_athlete: rider.id, p_term: term, p_coach: coach, p_saved: finished }); rider.coach = coach; dirty = false;
        return new File([pdf], fileName(finished), { type: 'application/pdf' });
      }));
      form.querySelector('[data-report-again]')?.addEventListener('click', event => work(event.currentTarget, async () => {
        const saved = await rpc('get_saved_term_report', { p_athlete: rider.id, p_term: term }); await maker(version);
        return new File([window.JKCTermReportPdf.build(saved, (await photos(client, [rider.id]))[rider.id] || '')], fileName(saved), { type: 'application/pdf' });
      }));
    }

    // Making a file takes a moment, and an iPhone may then want one more tap to save it.
    async function work(button, make) {
      const label = button.textContent; button.disabled = true; button.textContent = 'Making the report…';
      try {
        const file = await make(text => { if (button.isConnected) button.textContent = text; }), result = await saveFile(file);
        if (result === 'tap' && button.isConnected) {
          const save = button.cloneNode(true); save.disabled = false; save.textContent = 'Ready. Tap to save'; button.replaceWith(save); save.focus({ preventScroll: true });
          save.addEventListener('click', async () => { try { if (!await saveFile(file)) return; notify('Report saved.'); if (live() && save.isConnected) { const at = window.scrollY; draw(); window.scrollTo({ top: at, behavior: 'instant' }); } } catch (error) { console.warn(error); notify('The file couldn’t be saved. Try again.', 'error'); } });
          return;
        }
        if (result) notify('Report saved.');
        if (live() && result !== 'tap') { const at = window.scrollY; draw(); window.scrollTo({ top: at, behavior: 'instant' }); }
      } catch (error) { console.warn('Report export failed', error); notify(/report maker/.test(error?.message) ? error.message : 'The report couldn’t be made. Check your connection and try again.', 'error'); if (button.isConnected) { button.disabled = false; button.textContent = label; } }
    }
    const exportAll = (button, riders) => work(button, async say => {
      await maker(version); const pictures = await photos(client, riders.map(r => r.id)), files = [], used = new Set(); let missed = 0;
      for (const [index, rider] of riders.entries()) {
        say(`Making ${index + 1} of ${riders.length}…`);
        const report = fill(rider, data, signature()); let name = fileName(report); for (let n = 2; used.has(name.toLowerCase()); n += 1) name = fileName(report).replace(/\.pdf$/, ` ${n}.pdf`); used.add(name.toLowerCase());
        files.push({ name, data: window.JKCTermReportPdf.build(report, pictures[rider.id] || '') });
        try { rider.saved_at = await rpc('save_term_report', { p_athlete: rider.id, p_term: term, p_coach: rider.coach || {}, p_saved: report }); } catch (error) { console.warn(error); missed += 1; }
      }
      if (missed) notify(`${plural(missed, 'report')} couldn’t be kept in the app. They’re still in your download.`, 'error');
      return new File([window.JKCTermReportPdf.zip(files)], `JKC ${termLabel(term)} Reports.zip`, { type: 'application/zip' });
    });
    element.innerHTML = '<p class="reports-note" role="status">Loading…</p>';
    await load();
  }
  window.JKCTermReports = { mount, fill, termLabel };
})();
