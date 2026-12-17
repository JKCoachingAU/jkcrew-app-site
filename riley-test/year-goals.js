/* Rider year goals (3, 6 and 12 month). Private to the rider and their team's coaches.
   Everything is read and saved through database functions that check who is asking. */
(() => {
  'use strict';
  const YEAR = 2027;
  const HORIZONS = [
    { key: '12m', short: '12 months', max: 3, start: 1, add: 'Add another big goal' },
    { key: '6m', short: '6 months', max: 3, start: 1, add: 'Add another halfway goal' },
    { key: '3m', short: '3 months', max: 5, start: 3, add: 'Add another goal' },
  ];
  const halfwayMonth = () => (Date.now() <= new Date(`${YEAR}-06-30T23:59:59`).getTime() ? 'June' : 'December');
  const BRIEFS = {
    '12m': {
      step: 'Step 1 of 3', title: `Your big goal for ${YEAR}`,
      why: () => 'This is the one you’d be stoked to say you did by December. It should feel a bit scary. Everything else you set today is a step towards it. Chasing more than one? Add up to three.',
      examples: ['Drop in on the big quarter on my own', 'Make finals at Nationals'],
      titleLabel: index => (index ? `Big goal ${index + 1}` : `My big goal for ${YEAR}`),
      placeholder: index => ['Land a 360 tailwhip in a comp run', 'Make finals at Nationals', 'Ride the whole park without stopping'][index] || '',
      detailLabel: 'Why it matters to me', detailHint: 'One line is plenty.',
      missing: 'Write your big goal first. A few words is enough.',
    },
    '6m': {
      step: 'Step 2 of 3', title: 'The halfway mark',
      why: () => `December is a long way off. A halfway goal shows you in ${halfwayMonth()} if you’re on track, with time left to change the plan. More than one big goal? Set a halfway mark for each.`,
      examples: ['Drop in on the mini ramp 5 times in a row', '360 tailwhip to the resi, 5 landed in one session'],
      titleLabel: index => (index ? `Halfway goal ${index + 1}` : `By the end of ${halfwayMonth()} I will`),
      placeholder: index => ['360 tailwhip to the resi, 5 in one session', 'Ride my first comp', 'Land it on the box, not just the resi'][index] || '',
      detailLabel: 'How I’ll know I’ve done it', detailHint: 'Something you or your coach can see or count.',
      missing: 'Write your halfway goal first. A few words is enough.',
    },
    '3m': {
      step: 'Step 3 of 3', title: 'What you start now',
      why: () => 'Small goals are where the work gets done. Tick these off and the big ones get closer. Set up to five. Fewer is fine.',
      examples: ['Ride 2 sessions every week', 'Tailwhip over the box, 3 clean in one session'],
      lead: 'In the next 3 months I will',
      titleLabel: index => `Goal ${index + 1}${index ? ' (optional)' : ''}`,
      placeholder: index => ['Tailwhip over the box, 3 clean in a session', 'Ride 3 sessions every week', 'Send coach one clip a week', 'Stretch after every session', 'Learn one new trick on the resi'][index] || '',
      detailLabel: '', detailHint: '',
      missing: 'Add at least one goal you can start this week.',
    },
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const dayMonth = value => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  };
  const dueLabel = value => dayMonth(`${value}T00:00:00`);
  const daysLeft = value => Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000);
  const errorText = error => {
    const message = String(error?.message || error || '');
    if (navigator.onLine === false) return 'You’re offline. Reconnect and try again.';
    if (!message || /failed to fetch|networkerror|load failed|network request failed|timed? ?out/i.test(message)) return 'Couldn’t reach JKCREW just now.';
    return message;
  };
  const rpc = async (client, name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  };
  const draftKey = userId => `jkc-year-goals-draft-${YEAR}-${userId}`;
  const readDraft = userId => { try { return JSON.parse(localStorage.getItem(draftKey(userId)) || 'null'); } catch (_) { return null; } };
  const writeDraft = (userId, draft) => { try { localStorage.setItem(draftKey(userId), JSON.stringify(draft)); } catch (_) {} };
  const clearDraft = userId => { try { localStorage.removeItem(draftKey(userId)); } catch (_) {} };

  function celebrate({ eyebrow = 'Goal achieved', title = '', line = '', points = 0, button = 'Keep going' } = {}) {
    const layer = document.createElement('div');
    layer.className = 'year-goals-celebrate';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', eyebrow);
    const colours = ['#20e3c3', '#ffd60a', '#ff3b30', '#0a84ff', '#ffffff', '#30d158'];
    const confetti = Array.from({ length: 44 }, (_, index) => `<i style="left:${(index * 37) % 100}%;background:${colours[index % colours.length]};animation-delay:${(index % 11) * 0.09}s;animation-duration:${2.2 + (index % 5) * 0.35}s"></i>`).join('');
    layer.innerHTML = `<div class="year-goals-confetti" aria-hidden="true">${confetti}</div>
      <div class="year-goals-celebrate-card">
        <div class="year-goals-trophy" aria-hidden="true">★</div>
        <div class="eyebrow">${esc(eyebrow)}</div>
        <h2>${esc(title)}</h2>
        <p>${esc(line)}</p>
        ${Number(points) > 0 ? `<div class="year-goals-bonus"><small>Secret bonus unlocked</small><strong>+${Number(points)} JKC points</strong></div>` : ''}
        <button class="primary-btn" type="button">${esc(button)}</button>
      </div>`;
    const close = () => layer.remove();
    layer.querySelector('button').addEventListener('click', close);
    layer.addEventListener('click', event => { if (event.target === layer) close(); });
    document.body.append(layer);
    layer.querySelector('button').focus();
  }

  const groupsHtml = (goals, row) => HORIZONS.map(horizon => {
    const list = goals.filter(goal => goal.horizon === horizon.key);
    return list.length ? `<div class="year-goals-group"><h3>${esc(horizon.short)}</h3>${list.map(row).join('')}</div>` : '';
  }).join('');

  /* ---------- Rider: set-up pop-up, then a tracker card on Home ---------- */
  // One shared copy of the rider's goals, so the Home card and the pop-up always agree,
  // even when Home redraws itself while the pop-up is open.
  const store = { userId: '', data: null, loaded: false, fetchedAt: 0, loading: null, mounts: new Set(), dialog: null, closeDialog: null, deferred: false };
  let busy = false;

  function renderAll() {
    for (const mount of [...store.mounts]) {
      if (!mount.element.isConnected) { store.mounts.delete(mount); continue; }
      if (mount.current()) mount.render();
    }
  }

  function riderRow(goal) {
    const done = Boolean(goal.completed_at);
    const left = daysLeft(goal.due_on);
    const when = done ? 'Done' : left < 0 ? 'Past the date' : left <= 21 ? `${left} day${left === 1 ? '' : 's'} left` : `by ${dueLabel(goal.due_on)}`;
    return `<div class="year-goal-row ${done ? 'is-done' : ''}">
      <button class="year-goal-tick" type="button" data-goal-done="${esc(goal.id)}" ${done ? 'disabled' : ''} aria-label="${done ? 'Done' : `Mark “${esc(goal.title)}” as done`}">${done ? '✓' : ''}</button>
      <div><strong>${esc(goal.title)}</strong>${goal.detail ? `<small>${esc(goal.detail)}</small>` : ''}</div>
      <span class="year-goal-when ${!done && left < 0 ? 'is-late' : ''}">${esc(when)}</span>
    </div>`;
  }

  function renderRider(mount) {
    const { element, coachName } = mount;
    const goals = store.data?.goals || [];
    if (!goals.length) {
      // Normally the set-up pop-up is on screen. This card is the way back in if it was put off.
      element.innerHTML = `<section class="year-goals-card year-goals-invite" aria-label="${YEAR} goals">
        <div><div class="eyebrow">${YEAR} goals</div><h2>Set your <span>${YEAR}</span> goals</h2>
        <p>Three steps. About three minutes. Only you and ${esc(coachName)} can see them.</p></div>
        <button class="primary-btn" type="button" data-goals-start>${readDraft(store.userId) ? 'Keep going' : 'Set my goals'}</button>
      </section>`;
      element.querySelector('[data-goals-start]').addEventListener('click', () => openWizard(mount));
      return;
    }
    const done = goals.filter(goal => goal.completed_at);
    const open = goals.filter(goal => !goal.completed_at);
    const collapse = done.length > 3;
    const late = open.filter(goal => daysLeft(goal.due_on) < 0);
    const shortGoals = goals.filter(goal => goal.horizon === '3m');
    const needsNext = open.length > 0 && shortGoals.length > 0 && !shortGoals.some(goal => !goal.completed_at);
    const lateStep = late.length ? HORIZONS.findIndex(horizon => late.some(goal => goal.horizon === horizon.key)) + 1 : 1;
    element.innerHTML = `<section class="year-goals-card" aria-label="My ${YEAR} goals">
      <header><div><div class="eyebrow">Private · you and ${esc(coachName)}</div><h2>My <span>${YEAR}</span> goals</h2></div>
        <div class="year-goals-count"><strong>${done.length}</strong><small>of ${goals.length} done</small></div></header>
      <div class="year-goals-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${goals.length}" aria-valuenow="${done.length}"><i style="width:${Math.round(done.length / goals.length * 100)}%"></i></div>
      ${groupsHtml(collapse ? open : goals, riderRow)}
      ${late.length ? `<div class="year-goals-next is-late"><span><strong>Past the date.</strong> Still chasing ${late.length === 1 ? 'it' : 'them'}? Set a new date and keep going.</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="${lateStep}">Update my goals</button></div>` : ''}
      ${needsNext ? `<div class="year-goals-next"><span><strong>3-month goals done.</strong> Set the next ones while you’re on a roll.</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="3">Set next goals</button></div>` : ''}
      ${!open.length ? `<div class="year-goals-next"><span><strong>Every goal done.</strong> Massive year. Ready for a new one?</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="1">Add a goal</button></div>` : ''}
      ${collapse ? `<details class="year-goals-done"><summary>Done so far (${done.length})</summary>${groupsHtml(done, riderRow)}</details>` : ''}
      ${store.data.coach_note ? `<p class="year-goals-note"><strong>${esc(coachName)}:</strong> ${esc(store.data.coach_note)}</p>` : ''}
      ${open.length ? '<footer><button class="auth-text-btn" type="button" data-goals-edit="1">Change my goals</button></footer>' : ''}
    </section>`;
    element.querySelectorAll('[data-goals-edit]').forEach(button => button.addEventListener('click', () => openWizard(mount, { startStep: Number(button.dataset.goalsEdit) })));
    element.querySelectorAll('[data-goal-done]').forEach(button => button.addEventListener('click', () => confirmDone(mount, button.dataset.goalDone)));
  }

  function confirmDone(mount, goalId) {
    const goal = (store.data?.goals || []).find(entry => entry.id === goalId);
    if (!goal || goal.completed_at || busy) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'year-goals-confirm';
    dialog.innerHTML = `<div class="eyebrow">Be honest. This one’s for you.</div><h2>Did you do it?</h2><p>${esc(goal.title)}</p>
      <div class="year-goals-confirm-actions"><button class="secondary-btn" type="button" value="no">Not yet</button><button class="primary-btn" type="button" value="yes">Yes, I did it</button></div>`;
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.querySelector('[value=no]').addEventListener('click', () => dialog.close());
    dialog.querySelector('[value=yes]').addEventListener('click', async event => {
      if (busy) return;
      const button = event.currentTarget;
      busy = true; button.disabled = true; button.textContent = 'Saving…';
      try {
        const result = await rpc(mount.client, 'complete_my_year_goal', { p_goal_id: goalId });
        dialog.close();
        if (Array.isArray(result?.goals?.goals)) { store.data = result.goals; store.fetchedAt = Date.now(); }
        renderAll();
        celebrate({
          title: goal.title,
          line: goal.horizon === '12m' ? 'You set it. You chased it. You got it done. Massive.' : 'You said you would. You did. On to the next one.',
          points: Number(result?.points || 0),
        });
      } catch (error) {
        dialog.close();
        mount.notify(errorText(error), 'error');
      } finally { busy = false; }
    });
    document.body.append(dialog);
    dialog.showModal();
  }

  // The guided set-up. `forced` is the first-time pop-up: it has no close button and
  // comes straight back if it is dismissed, until the goals are saved.
  function openWizard(mount, { forced = false, startStep = 0 } = {}) {
    if (store.dialog) return;
    const { client, coachName, notify } = mount;
    const userId = store.userId;
    const existing = store.data?.goals || [];
    const firstTime = !existing.length;
    const hasDone = key => existing.some(goal => goal.horizon === key && goal.completed_at);
    const blank = () => ({ id: '', title: '', detail: '' });
    const draft = {};
    for (const horizon of HORIZONS) {
      const current = existing.filter(goal => goal.horizon === horizon.key && !goal.completed_at).slice(0, horizon.max)
        .map(goal => ({ id: goal.id, title: goal.title, detail: goal.detail || '' }));
      draft[horizon.key] = current.length ? current : Array.from({ length: horizon.start }, blank);
    }
    if (firstTime) {
      // An unfinished set-up on this device carries on where the rider left it.
      const saved = readDraft(userId);
      for (const horizon of HORIZONS) {
        const entries = Array.isArray(saved?.[horizon.key]) ? saved[horizon.key].slice(0, horizon.max) : [];
        if (entries.some(entry => String(entry?.title || '').trim())) {
          draft[horizon.key] = entries.map(entry => ({ id: '', title: String(entry?.title || '').slice(0, 140), detail: String(entry?.detail || '').slice(0, 280) }));
        }
      }
    }
    let step = firstTime ? 0 : Math.max(1, Math.min(4, startStep || 1));
    let finished = false, saving = false, saveFailed = false;
    const dialog = document.createElement('dialog');
    dialog.className = `year-goals-wizard ${forced ? 'is-forced' : ''}`;
    dialog.setAttribute('aria-label', `${YEAR} goals`);
    dialog.tabIndex = -1;

    const collect = () => {
      dialog.querySelectorAll('[data-goal-field]').forEach(field => {
        const [key, index, name] = field.dataset.goalField.split(':');
        const entry = draft[key]?.[Number(index)];
        if (entry) entry[name] = field.value;
      });
      if (firstTime) writeDraft(userId, draft);
    };
    const fail = message => {
      const target = dialog.querySelector('.year-goals-error');
      if (!target) return notify(message, 'error');
      target.textContent = message; target.hidden = false;
      target.scrollIntoView?.({ block: 'nearest' });
    };
    const reviewHtml = () => HORIZONS.map(horizon => {
      const filled = draft[horizon.key].filter(entry => entry.title.trim());
      return filled.length ? `<div class="year-goals-group"><h3>${esc(horizon.short)}</h3>${filled.map(entry => `<div class="year-goal-row"><span class="year-goal-tick" aria-hidden="true"></span><div><strong>${esc(entry.title.trim())}</strong>${entry.detail.trim() ? `<small>${esc(entry.detail.trim())}</small>` : ''}</div></div>`).join('')}</div>` : '';
    }).join('');
    const stepHtml = () => {
      if (step === 0) {
        return `<div class="eyebrow">${YEAR} goals</div><h2>Let’s set your <span>${YEAR}</span> goals</h2>
          <p>Riders who know what they’re chasing progress faster. A goal gives every session a reason.</p>
          <ol class="year-goals-steps"><li><strong>12 months</strong><span>Your big goal</span></li><li><strong>6 months</strong><span>The halfway mark</span></li><li><strong>3 months</strong><span>What you start now</span></li></ol>
          <p>Three steps. About three minutes. They save to your home page so you can tick them off all year.</p>
          <p class="year-goals-private">Only you and ${esc(coachName)} can see your goals.</p>`;
      }
      if (step === 4) {
        return `<div class="eyebrow">Last look</div><h2>${firstTime ? 'Lock them in' : 'Your goals'}</h2>
          <p>Read them out loud. If they make you want to go ride, they’re right.</p>${reviewHtml()}`;
      }
      const horizon = HORIZONS[step - 1], key = horizon.key, brief = BRIEFS[key];
      const bigGoals = key === '12m' ? [] : draft['12m'].map(entry => entry.title.trim()).filter(Boolean);
      const fields = draft[key].map((entry, index) => `<div class="year-goals-entry">
          <div class="field"><label for="yg-${key}-${index}">${esc(brief.titleLabel(index))}</label>
            <div class="year-goals-entry-row"><input id="yg-${key}-${index}" data-goal-field="${key}:${index}:title" maxlength="140" value="${esc(entry.title)}" placeholder="${esc(brief.placeholder(index))}" autocomplete="off" enterkeyhint="next">
            ${draft[key].length > 1 ? `<button class="year-goals-remove" type="button" data-goal-remove="${key}:${index}" aria-label="Remove ${esc(brief.titleLabel(index))}">✕</button>` : ''}</div></div>
          ${brief.detailLabel ? `<div class="field"><label for="yg-${key}-${index}-d">${esc(brief.detailLabel)}</label><input id="yg-${key}-${index}-d" data-goal-field="${key}:${index}:detail" maxlength="280" value="${esc(entry.detail)}" placeholder="${esc(brief.detailHint)}" autocomplete="off" enterkeyhint="next"></div>` : ''}
        </div>`).join('');
      return `<div class="eyebrow">${esc(brief.step)}</div><h2>${esc(brief.title)}</h2>
        <div class="year-goals-brief"><strong>Why this matters</strong><p>${esc(brief.why())}</p>
          <div class="year-goals-example"><span>${brief.examples.length > 1 ? 'Examples' : 'Example'}</span>${brief.examples.map(example => `<em>${esc(example)}</em>`).join('')}</div></div>
        ${bigGoals.length ? `<div class="year-goals-towards"><span>You’re working towards</span>${bigGoals.map(title => `<strong>${esc(title)}</strong>`).join('')}</div>` : ''}
        ${brief.lead ? `<p class="year-goals-label">${esc(brief.lead)}</p>` : ''}
        ${hasDone(key) ? '<p class="year-goals-private">You’ve already ticked one of these off. Add a new one if you want another to chase.</p>' : ''}
        ${fields}
        ${draft[key].length < horizon.max ? `<button class="secondary-btn compact-btn year-goals-add" type="button" data-goal-add="${key}">+ ${esc(horizon.add)}</button>` : ''}`;
    };
    const paint = (focusSelector = '') => {
      dialog.innerHTML = `<div class="year-goals-wizard-inner">
        ${forced ? '' : '<button class="year-goals-close" type="button" data-wizard-close aria-label="Close">✕</button>'}
        <div class="year-goals-dots" aria-hidden="true">${[0, 1, 2, 3, 4].map(index => `<i class="${index <= step ? 'on' : ''}"></i>`).join('')}</div>
        <div class="year-goals-wizard-body">${stepHtml()}<p class="year-goals-error" role="alert" hidden></p></div>
        <div class="year-goals-wizard-actions">
          ${step > (firstTime ? 0 : 1) ? '<button class="secondary-btn" type="button" data-wizard-back>Back</button>' : '<span></span>'}
          <button class="primary-btn" type="button" data-wizard-next>${step === 0 ? 'Let’s go' : step === 4 ? (firstTime ? 'Lock them in' : 'Save goals') : 'Next'}</button>
        </div>
        ${forced && saveFailed ? '<button class="auth-text-btn year-goals-later" type="button" data-wizard-later>Can’t save right now? Finish later</button>' : ''}
      </div>`;
      dialog.querySelector('[data-wizard-close]')?.addEventListener('click', () => { collect(); finished = true; dialog.close(); });
      dialog.querySelector('[data-wizard-back]')?.addEventListener('click', () => { collect(); step -= 1; paint(); });
      dialog.querySelector('[data-wizard-next]').addEventListener('click', next);
      dialog.querySelector('[data-wizard-later]')?.addEventListener('click', () => { collect(); finished = true; store.deferred = true; dialog.close(); });
      dialog.querySelector('[data-goal-add]')?.addEventListener('click', event => {
        collect();
        const key = event.currentTarget.dataset.goalAdd;
        draft[key].push(blank());
        paint(`#yg-${key}-${draft[key].length - 1}`);
      });
      dialog.querySelectorAll('[data-goal-remove]').forEach(button => button.addEventListener('click', () => {
        collect();
        const [key, index] = button.dataset.goalRemove.split(':');
        draft[key].splice(Number(index), 1);
        if (!draft[key].length) draft[key].push(blank());
        if (firstTime) writeDraft(userId, draft);
        paint();
      }));
      const fields = [...dialog.querySelectorAll('[data-goal-field]')];
      fields.forEach((field, index) => {
        field.addEventListener('input', collect);
        field.addEventListener('keydown', event => {
          if (event.key !== 'Enter' || event.isComposing) return;
          event.preventDefault();
          if (fields[index + 1]) fields[index + 1].focus(); else next();
        });
      });
      const target = focusSelector ? dialog.querySelector(focusSelector) : null;
      if (target) target.focus();
      else { dialog.querySelector('.year-goals-wizard-body').scrollTop = 0; if (dialog.open) dialog.focus({ preventScroll: true }); }
    };
    async function next() {
      collect();
      if (saving) return;
      if (step >= 1 && step <= 3) {
        const key = HORIZONS[step - 1].key;
        const titles = draft[key].map(entry => entry.title.trim());
        if (!titles.some(Boolean) && !hasDone(key)) return fail(BRIEFS[key].missing);
        if (titles.some(title => title && title.length < 3)) return fail('Make each goal at least a few letters long.');
      }
      if (step < 4) { step += 1; paint(); return; }
      const missing = HORIZONS.find(horizon => !draft[horizon.key].some(entry => entry.title.trim()) && !hasDone(horizon.key));
      if (missing) { step = HORIZONS.indexOf(missing) + 1; paint(); return fail(BRIEFS[missing.key].missing); }
      const button = dialog.querySelector('[data-wizard-next]');
      saving = true; button.disabled = true; button.textContent = 'Saving…';
      const payload = HORIZONS.flatMap(horizon => draft[horizon.key].filter(entry => entry.title.trim())
        .map(entry => ({ id: entry.id || null, horizon: horizon.key, title: entry.title.trim(), detail: (entry.detail || '').trim() })));
      try {
        const savedGoals = await rpc(client, 'save_my_year_goals', { p_year: YEAR, p_goals: payload });
        if (!savedGoals || !Array.isArray(savedGoals.goals) || !savedGoals.goals.length) throw new Error('Your goals did not save.');
        store.data = savedGoals; store.loaded = true; store.fetchedAt = Date.now();
        clearDraft(userId);
        finished = true;
        dialog.close();
        if (firstTime) celebrate({ eyebrow: `${YEAR} goals`, title: 'Locked in', line: 'Your goals live on your home page now. Tick them off as you get them done.', button: 'Let’s ride' });
        else notify('Goals updated.');
      } catch (error) {
        saving = false; saveFailed = true;
        paint();
        fail(`${errorText(error)} Your goals are still here. Try again.`);
      }
    }
    dialog.addEventListener('cancel', event => { if (forced && !finished) event.preventDefault(); else collect(); });
    dialog.addEventListener('close', () => {
      if (forced && !finished) {
        // Dismissed without finishing (a second Escape, the Android back button): bring it straight back.
        window.setTimeout(() => { if (dialog.isConnected && !dialog.open) { try { dialog.showModal(); } catch (_) {} } }, 0);
        return;
      }
      dialog.remove();
      store.dialog = null; store.closeDialog = null;
      renderAll();
    });
    store.dialog = dialog;
    store.closeDialog = () => { finished = true; try { dialog.close(); } catch (_) { dialog.remove(); store.dialog = null; store.closeDialog = null; } };
    document.body.append(dialog);
    paint();
    try { dialog.showModal(); }
    catch (_) {
      // Very old browsers without pop-up support: leave the Home card as the way in.
      finished = true; store.deferred = true;
      dialog.remove(); store.dialog = null; store.closeDialog = null;
    }
  }

  function mountRider({ element, client, userId, coachName = 'your coach', isCurrent = () => true, notify = () => {}, waitForSession = false } = {}) {
    if (!element || !client?.rpc || !userId) return { destroy() {}, sessionKnown() {} };
    if (store.userId !== userId) {
      store.closeDialog?.();
      Object.assign(store, { userId, data: null, loaded: false, fetchedAt: 0, loading: null, dialog: null, closeDialog: null, deferred: false });
      store.mounts.clear();
    }
    let destroyed = false;
    // A rider in the middle of a timed session is never interrupted by the pop-up.
    let session = waitForSession ? 'unknown' : 'clear';
    const mount = { element, client, coachName, notify, current: () => !destroyed && element.isConnected && isCurrent(), render() { renderRider(mount); } };
    store.mounts.add(mount);
    const maybePrompt = () => {
      if (destroyed || !mount.current() || !store.loaded || store.dialog || store.deferred || session !== 'clear') return;
      if ((store.data?.goals || []).length) return;
      openWizard(mount, { forced: true });
    };
    if (store.loaded) mount.render();
    else element.innerHTML = `<section class="year-goals-card year-goals-skeleton" aria-hidden="true"><div class="eyebrow">${YEAR} goals</div><i></i><i></i></section>`;
    (async () => {
      if (!store.loaded || Date.now() - store.fetchedAt > 60000) {
        try {
          if (!store.loading) store.loading = rpc(client, 'get_my_year_goals', { p_year: YEAR }).finally(() => { store.loading = null; });
          const data = await store.loading;
          if (store.userId !== userId) return;
          // Only a proper answer counts. Anything else is treated like a failed load, so nothing pops up by mistake.
          if (!data || !Array.isArray(data.goals)) throw new Error('Unexpected goals answer');
          store.data = data; store.loaded = true; store.fetchedAt = Date.now();
        } catch (_) {
          // Goals are an extra: if they can't load, Home carries on without them and nothing pops up.
          if (!store.loaded && !destroyed && element.isConnected) element.innerHTML = '';
          return;
        }
      }
      renderAll();
      maybePrompt();
    })();
    const fallback = waitForSession ? window.setTimeout(() => { if (session === 'unknown') { session = 'clear'; maybePrompt(); } }, 6000) : 0;
    return {
      destroy() { destroyed = true; window.clearTimeout(fallback); store.mounts.delete(mount); },
      sessionKnown(timerRunning) { session = timerRunning ? 'busy' : 'clear'; maybePrompt(); },
    };
  }

  /* ---------- Coach views ---------- */
  const coachRow = (goal, { reopen = false } = {}) => `<div class="year-goal-row ${goal.completed_at ? 'is-done' : ''}">
      <span class="year-goal-tick" aria-hidden="true">${goal.completed_at ? '✓' : ''}</span>
      <div><strong>${esc(goal.title)}</strong>${goal.detail ? `<small>${esc(goal.detail)}</small>` : ''}</div>
      <span class="year-goal-when">${goal.completed_at ? `Done ${esc(dayMonth(goal.completed_at))}${Number(goal.points) ? ` · +${Number(goal.points)} pts` : ''}` : `by ${esc(dueLabel(goal.due_on))}`}</span>
      ${reopen && goal.completed_at ? `<button class="secondary-btn compact-btn" type="button" data-goal-reopen="${esc(goal.id)}">Reopen</button>` : ''}
    </div>`;

  // One rider's goals, on that rider's page.
  function mountCoach({ element, client, athleteId, athleteName = 'This rider', notify = () => {} } = {}) {
    if (!element || !client?.rpc || !athleteId) return { destroy() {} };
    let destroyed = false, data = null;
    const current = () => !destroyed && element.isConnected;
    function render() {
      if (!current()) return;
      const goals = data?.goals || [];
      const done = goals.filter(goal => goal.completed_at).length;
      element.innerHTML = `<section class="panel year-goals-coach" aria-label="${YEAR} goals">
        <div class="panel-head"><div><div class="panel-title">${YEAR} goals</div><div class="panel-meta">Private to ${esc(athleteName)} and their coaches${goals.length ? ` · ${done} of ${goals.length} done` : ''}</div></div></div>
        ${goals.length ? groupsHtml(goals, goal => coachRow(goal, { reopen: true })) : `<div class="empty compact-empty">${esc(athleteName)} hasn’t set ${YEAR} goals yet. The set-up pops up when they next open the app and stays until it’s done.</div>`}
        <form class="year-goals-note-form"><div class="field"><label for="year-goals-note">Your note to ${esc(athleteName)}</label><textarea id="year-goals-note" maxlength="600" placeholder="Shown on their goals card on Home.">${esc(data?.coach_note || '')}</textarea></div><button class="secondary-btn compact-btn" type="submit">Save note</button></form>
      </section>`;
      element.querySelector('.year-goals-note-form').addEventListener('submit', async event => {
        event.preventDefault();
        const button = event.currentTarget.querySelector('button');
        button.disabled = true;
        try {
          data = await rpc(client, 'set_rider_year_goal_note', { p_athlete_id: athleteId, p_year: YEAR, p_note: event.currentTarget.querySelector('textarea').value });
          notify('Note saved.');
          render();
        } catch (error) { button.disabled = false; notify(errorText(error), 'error'); }
      });
      element.querySelectorAll('[data-goal-reopen]').forEach(button => button.addEventListener('click', async () => {
        if (!window.confirm('Reopen this goal? It goes back to not done and any points it earned are taken off.')) return;
        button.disabled = true;
        try { data = await rpc(client, 'reopen_rider_year_goal', { p_goal_id: button.dataset.goalReopen }); notify('Goal reopened.'); render(); }
        catch (error) { button.disabled = false; notify(errorText(error), 'error'); }
      }));
    }
    (async () => {
      try { data = await rpc(client, 'get_rider_year_goals', { p_athlete_id: athleteId, p_year: YEAR }); render(); }
      catch (_) { if (current()) element.innerHTML = ''; }
    })();
    return { destroy() { destroyed = true; } };
  }

  // Every rider's goals in one place (Riders tab), plus a small tag next to each rider's name.
  function mountTeam({ element, root, client, onOpenRider = () => {} } = {}) {
    if (!client?.rpc) return { destroy() {} };
    let destroyed = false;
    (async () => {
      let riders;
      try { riders = await rpc(client, 'get_team_year_goals', { p_year: YEAR }); }
      catch (_) { if (!destroyed && element?.isConnected) element.innerHTML = ''; return; }
      if (destroyed) return;
      riders = Array.isArray(riders) ? riders : [];
      const byRider = new Map(riders.map(rider => [rider.athlete_id, rider]));
      for (const tag of root ? [...root.querySelectorAll('[data-year-goal-tag]')] : []) {
        const rider = byRider.get(tag.dataset.yearGoalTag);
        if (!rider || !tag.isConnected) continue;
        const goals = (rider.goals || []).length, done = (rider.goals || []).filter(goal => goal.completed_at).length;
        if (!goals && rider.dashboard_only) continue;
        tag.textContent = goals ? `Goals ${done}/${goals}` : 'No goals yet';
        tag.classList.toggle('is-missing', !goals);
        tag.classList.toggle('is-complete', goals > 0 && done === goals);
        tag.hidden = false;
      }
      if (!element?.isConnected) return;
      const setUp = riders.filter(rider => (rider.goals || []).length);
      const waiting = riders.filter(rider => !(rider.goals || []).length && !rider.dashboard_only);
      const total = setUp.length + waiting.length;
      if (!total) { element.innerHTML = ''; return; }
      element.innerHTML = `<section class="panel year-goals-team" aria-label="${YEAR} goals for your riders">
        <details>
          <summary><div><div class="panel-title">${YEAR} goals</div><div class="panel-meta">${setUp.length} of ${total} riders have set theirs · private to each rider and their coaches</div></div><span class="year-goals-team-toggle" aria-hidden="true"></span></summary>
          ${waiting.length ? `<p class="year-goals-team-missing"><strong>Still to set (${waiting.length}):</strong> ${waiting.map(rider => esc(rider.display_name)).join(', ')}</p>` : '<p class="year-goals-team-missing"><strong>Every rider has set their goals.</strong></p>'}
          <div class="year-goals-team-list">${setUp.map(rider => {
            const goals = rider.goals || [], done = goals.filter(goal => goal.completed_at).length;
            return `<details class="year-goals-team-rider"><summary><strong>${esc(rider.display_name)}</strong><span class="year-goal-tag ${done === goals.length ? 'is-complete' : ''}">${done} of ${goals.length} done</span></summary>
              ${groupsHtml(goals, coachRow)}
              ${rider.coach_note ? `<p class="year-goals-note"><strong>Your note:</strong> ${esc(rider.coach_note)}</p>` : ''}
              <button class="secondary-btn compact-btn" type="button" data-goals-open-rider="${esc(rider.athlete_id)}">Open rider</button>
            </details>`;
          }).join('')}</div>
        </details>
      </section>`;
      element.querySelectorAll('[data-goals-open-rider]').forEach(button => button.addEventListener('click', () => onOpenRider(button.dataset.goalsOpenRider)));
    })();
    return { destroy() { destroyed = true; } };
  }

  window.JKCYearGoals = { mountRider, mountCoach, mountTeam, celebrate, year: YEAR };
})();
