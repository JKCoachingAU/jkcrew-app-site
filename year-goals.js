/* Rider year goals (3, 6 and 12 month). Private to the rider and their team's coaches.
   Everything is read and saved through database functions that check who is asking. */
(() => {
  'use strict';
  const YEAR = 2027;
  const HORIZONS = [
    { key: '12m', label: '12-month goal', short: '12 months', max: 1 },
    { key: '6m', label: '6-month goal', short: '6 months', max: 1 },
    { key: '3m', label: '3-month goals', short: '3 months', max: 3 },
  ];
  const BRIEFS = {
    intro: {
      title: `Let’s set your ${YEAR} goals`,
      body: [
        'Riders who know what they’re chasing get better faster. A goal gives every session a reason.',
        'You’ll set one big goal for the year, one halfway goal, and a few small ones you can start on this week.',
      ],
    },
    '12m': {
      step: 'Step 1 of 3', title: 'Your big goal for the year',
      why: 'This is the one you’d be stoked to say you did by December. It’s meant to feel a bit scary. Everything else you set today is a step towards it.',
      example: 'Land a 360 tailwhip in a comp run',
      titleLabel: 'My big goal for 2027', detailLabel: 'Why it matters to me', detailHint: 'One line is plenty.',
    },
    '6m': {
      step: 'Step 2 of 3', title: 'Your halfway goal',
      why: 'A year is a long way off. A halfway goal shows you in June whether you’re on track, while there’s still time to change the plan.',
      example: '360 tailwhip to the resi, 5 landed in one session',
      titleLabel: 'By the end of June I will', detailLabel: 'How I’ll know I’ve done it', detailHint: 'Something you or your coach could see or count.',
    },
    '3m': {
      step: 'Step 3 of 3', title: 'Goals to start this week',
      why: 'Small goals are where the work happens. Ticking these off builds the skills and the confidence for the bigger ones. Pick up to three.',
      example: 'Tailwhip over the box, 3 clean in one session · Ride 3 sessions every week',
      titleLabel: 'In the next 3 months I will', detailLabel: '', detailHint: '',
    },
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const dueLabel = value => {
    const date = new Date(`${value}T00:00:00`);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  };
  const daysLeft = value => Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000);
  const errorText = error => String(error?.message || error || 'Something went wrong. Please try again.');
  const rpc = async (client, name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  };
  const draftKey = userId => `jkc-year-goals-draft-${YEAR}-${userId}`;
  const readDraft = userId => { try { return JSON.parse(localStorage.getItem(draftKey(userId)) || 'null'); } catch (_) { return null; } };
  const writeDraft = (userId, draft) => { try { localStorage.setItem(draftKey(userId), JSON.stringify(draft)); } catch (_) {} };
  const clearDraft = userId => { try { localStorage.removeItem(draftKey(userId)); } catch (_) {} };

  function celebrate({ title, line, points }) {
    const layer = document.createElement('div');
    layer.className = 'year-goals-celebrate';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', 'Goal achieved');
    const colours = ['#20e3c3', '#ffd60a', '#ff3b30', '#0a84ff', '#ffffff', '#30d158'];
    const confetti = Array.from({ length: 44 }, (_, index) => `<i style="left:${(index * 37) % 100}%;background:${colours[index % colours.length]};animation-delay:${(index % 11) * 0.09}s;animation-duration:${2.2 + (index % 5) * 0.35}s"></i>`).join('');
    layer.innerHTML = `<div class="year-goals-confetti" aria-hidden="true">${confetti}</div>
      <div class="year-goals-celebrate-card">
        <div class="year-goals-trophy" aria-hidden="true">★</div>
        <div class="eyebrow">Goal achieved</div>
        <h2>${esc(title)}</h2>
        <p>${esc(line)}</p>
        ${points > 0 ? `<div class="year-goals-bonus"><small>Secret bonus unlocked</small><strong>+${Number(points)} JKC points</strong></div>` : ''}
        <button class="primary-btn" type="button">Keep going</button>
      </div>`;
    const close = () => layer.remove();
    layer.querySelector('button').addEventListener('click', close);
    layer.addEventListener('click', event => { if (event.target === layer) close(); });
    document.body.append(layer);
    layer.querySelector('button').focus();
  }

  /* ---------- Rider: home page card + guided set-up ---------- */
  function mountRider({ element, client, userId, coachName = 'your coach', isCurrent = () => true, notify = () => {} } = {}) {
    if (!element || !client?.rpc || !userId) return { destroy() {} };
    let destroyed = false, data = null, busy = false;
    const current = () => !destroyed && element.isConnected && isCurrent();
    const goalsFor = key => (data?.goals || []).filter(goal => goal.horizon === key);

    function row(goal) {
      const done = Boolean(goal.completed_at);
      const left = daysLeft(goal.due_on);
      const when = done ? 'Done' : left < 0 ? 'Past the date · still chasing?' : left <= 21 ? `${left} day${left === 1 ? '' : 's'} left` : `by ${dueLabel(goal.due_on)}`;
      return `<div class="year-goal-row ${done ? 'is-done' : ''}">
        <button class="year-goal-tick" type="button" data-goal-done="${esc(goal.id)}" ${done ? 'disabled' : ''} aria-label="${done ? 'Done' : `Mark “${esc(goal.title)}” as done`}">${done ? '✓' : ''}</button>
        <div><strong>${esc(goal.title)}</strong>${goal.detail ? `<small>${esc(goal.detail)}</small>` : ''}</div>
        <span class="year-goal-when ${!done && left < 0 ? 'is-late' : ''}">${esc(when)}</span>
      </div>`;
    }

    function render() {
      if (!current()) return;
      const goals = data?.goals || [];
      if (!goals.length) {
        const draft = readDraft(userId);
        element.innerHTML = `<section class="year-goals-card year-goals-invite" aria-label="${YEAR} goals">
          <div><div class="eyebrow">${YEAR} goals</div><h2>Set your <span>${YEAR}</span> goals</h2>
          <p>Three quick steps. Start with the big one, then work back to what you can do this week. Only you and ${esc(coachName)} can see them.</p></div>
          <button class="primary-btn" type="button" data-goals-start>${draft ? 'Keep going' : 'Set my goals'}</button>
        </section>`;
        element.querySelector('[data-goals-start]').addEventListener('click', () => openWizard(0));
        return;
      }
      const done = goals.filter(goal => goal.completed_at).length;
      const allDone = done === goals.length;
      const openShort = goalsFor('3m').filter(goal => !goal.completed_at).length;
      const needsNext = !allDone && goalsFor('3m').length > 0 && openShort === 0;
      element.innerHTML = `<section class="year-goals-card" aria-label="My ${YEAR} goals">
        <header><div><div class="eyebrow">Private · you and ${esc(coachName)}</div><h2>My <span>${YEAR}</span> goals</h2></div>
          <div class="year-goals-count"><strong>${done}</strong><small>of ${goals.length} done</small></div></header>
        <div class="year-goals-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${goals.length}" aria-valuenow="${done}"><i style="width:${Math.round(done / goals.length * 100)}%"></i></div>
        ${HORIZONS.map(horizon => {
          const list = goalsFor(horizon.key);
          return list.length ? `<div class="year-goals-group"><h3>${esc(horizon.short)}</h3>${list.map(row).join('')}</div>` : '';
        }).join('')}
        ${needsNext ? `<div class="year-goals-next"><strong>3-month goals done.</strong> Set the next ones while you’re on a roll.<button class="secondary-btn compact-btn" type="button" data-goals-edit="3">Set next goals</button></div>` : ''}
        ${allDone ? `<div class="year-goals-next"><strong>Every goal done.</strong> That’s a big year. Set a new one any time.<button class="secondary-btn compact-btn" type="button" data-goals-edit="1">Add a goal</button></div>` : ''}
        ${data.coach_note ? `<p class="year-goals-note"><strong>${esc(coachName)}:</strong> ${esc(data.coach_note)}</p>` : ''}
        <footer><button class="auth-text-btn" type="button" data-goals-edit="1">Change my goals</button></footer>
      </section>`;
      element.querySelectorAll('[data-goals-edit]').forEach(button => button.addEventListener('click', () => openWizard(Number(button.dataset.goalsEdit))));
      element.querySelectorAll('[data-goal-done]').forEach(button => button.addEventListener('click', () => confirmDone(button.dataset.goalDone)));
    }

    function confirmDone(goalId) {
      const goal = (data?.goals || []).find(entry => entry.id === goalId);
      if (!goal || goal.completed_at || busy) return;
      const dialog = document.createElement('dialog');
      dialog.className = 'year-goals-confirm';
      dialog.innerHTML = `<div class="eyebrow">Be honest, this one’s for you</div><h2>Did you do it?</h2><p>${esc(goal.title)}</p>
        <div class="year-goals-confirm-actions"><button class="secondary-btn" type="button" value="no">Not yet</button><button class="primary-btn" type="button" value="yes">Yes, I did it</button></div>`;
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
      dialog.querySelector('[value=no]').addEventListener('click', () => dialog.close());
      dialog.querySelector('[value=yes]').addEventListener('click', async event => {
        if (busy) return;
        busy = true; event.currentTarget.disabled = true; event.currentTarget.textContent = 'Saving…';
        try {
          const result = await rpc(client, 'complete_my_year_goal', { p_goal_id: goalId });
          dialog.close();
          if (result?.goals) data = result.goals;
          render();
          const big = goal.horizon === '12m';
          celebrate({ title: goal.title, line: big ? 'You set it a year ago and you got it done. Massive.' : 'You said you would, and you did. On to the next one.', points: Number(result?.points || 0) });
        } catch (error) {
          dialog.close();
          notify(errorText(error), 'error');
        } finally { busy = false; }
      });
      document.body.append(dialog);
      dialog.showModal();
    }

    function openWizard(startStep = 0) {
      const existing = data?.goals || [];
      const saved = readDraft(userId);
      const slot = (key, index) => existing.filter(goal => goal.horizon === key && !goal.completed_at)[index] || null;
      const draft = {
        '12m': [{ id: slot('12m', 0)?.id || '', title: slot('12m', 0)?.title || '', detail: slot('12m', 0)?.detail || '' }],
        '6m': [{ id: slot('6m', 0)?.id || '', title: slot('6m', 0)?.title || '', detail: slot('6m', 0)?.detail || '' }],
        '3m': [0, 1, 2].map(index => ({ id: slot('3m', index)?.id || '', title: slot('3m', index)?.title || '', detail: '' })),
      };
      // An unfinished set-up on this device carries on where the rider left it.
      if (!existing.length && saved) {
        for (const horizon of HORIZONS) (saved[horizon.key] || []).forEach((entry, index) => {
          if (draft[horizon.key][index]) Object.assign(draft[horizon.key][index], { title: String(entry.title || '').slice(0, 140), detail: String(entry.detail || '').slice(0, 280) });
        });
      }
      const lockedBig = existing.some(goal => goal.horizon === '12m' && goal.completed_at) && !slot('12m', 0);
      let step = Math.max(0, Math.min(4, existing.length ? Math.max(1, startStep) : startStep));
      const dialog = document.createElement('dialog');
      dialog.className = 'year-goals-wizard';
      dialog.setAttribute('aria-label', `${YEAR} goals`);
      const collect = () => {
        dialog.querySelectorAll('[data-goal-field]').forEach(field => {
          const [key, index, name] = field.dataset.goalField.split(':');
          draft[key][Number(index)][name] = field.value;
        });
        if (!existing.length) writeDraft(userId, draft);
      };
      const stepsHtml = () => {
        if (step === 0) {
          return `<div class="eyebrow">${YEAR} goals</div><h2>${esc(BRIEFS.intro.title)}</h2>
            ${BRIEFS.intro.body.map(line => `<p>${esc(line)}</p>`).join('')}
            <ol class="year-goals-steps"><li><strong>12 months</strong><span>The big one</span></li><li><strong>6 months</strong><span>The halfway mark</span></li><li><strong>3 months</strong><span>What you start now</span></li></ol>
            <p class="year-goals-private">Only you and ${esc(coachName)} can see your goals.</p>`;
        }
        if (step === 4) {
          const lines = HORIZONS.map(horizon => {
            const filled = draft[horizon.key].filter(entry => entry.title.trim());
            return filled.length ? `<div class="year-goals-group"><h3>${esc(horizon.short)}</h3>${filled.map(entry => `<div class="year-goal-row"><span class="year-goal-tick" aria-hidden="true"></span><div><strong>${esc(entry.title.trim())}</strong>${entry.detail.trim() ? `<small>${esc(entry.detail.trim())}</small>` : ''}</div></div>`).join('')}</div>` : '';
          }).join('');
          return `<div class="eyebrow">Last look</div><h2>Lock them in</h2><p>Read them out loud. If they make you want to go and ride, they’re right.</p>${lines}`;
        }
        const key = HORIZONS[step - 1].key, brief = BRIEFS[key];
        const fields = draft[key].map((entry, index) => `
          <div class="field"><label for="yg-${key}-${index}">${esc(key === '3m' ? `Goal ${index + 1}${index ? ' (optional)' : ''}` : brief.titleLabel)}</label>
            <input id="yg-${key}-${index}" data-goal-field="${key}:${index}:title" maxlength="140" value="${esc(entry.title)}" placeholder="${esc(key === '3m' ? ['Tailwhip over the box, 3 clean in a session', 'Ride 3 sessions every week', 'Send coach one clip a week'][index] : brief.example)}" autocomplete="off"></div>
          ${brief.detailLabel ? `<div class="field"><label for="yg-${key}-${index}-d">${esc(brief.detailLabel)}</label><input id="yg-${key}-${index}-d" data-goal-field="${key}:${index}:detail" maxlength="280" value="${esc(entry.detail)}" placeholder="${esc(brief.detailHint)}" autocomplete="off"></div>` : ''}`).join('');
        const locked = key === '12m' && lockedBig;
        return `<div class="eyebrow">${esc(brief.step)}</div><h2>${esc(brief.title)}</h2>
          <div class="year-goals-brief"><strong>Why this matters</strong><p>${esc(brief.why)}</p><p class="year-goals-example"><span>Example</span>${esc(brief.example)}</p></div>
          ${key === '3m' ? `<p class="year-goals-label">${esc(brief.titleLabel)}</p>` : ''}
          ${locked ? '<p class="year-goals-private">You’ve already smashed your big goal. Add a new one if you want another to chase.</p>' : ''}
          ${fields}
          <p class="year-goals-error" role="alert" hidden></p>`;
      };
      const paint = () => {
        dialog.innerHTML = `<form method="dialog" class="year-goals-wizard-inner">
          <button class="year-goals-close" type="button" data-wizard-close aria-label="Close">✕</button>
          <div class="year-goals-dots" aria-hidden="true">${[0, 1, 2, 3, 4].map(index => `<i class="${index <= step ? 'on' : ''}"></i>`).join('')}</div>
          <div class="year-goals-wizard-body">${stepsHtml()}</div>
          <div class="year-goals-wizard-actions">
            ${step > (existing.length ? 1 : 0) ? '<button class="secondary-btn" type="button" data-wizard-back>Back</button>' : '<span></span>'}
            <button class="primary-btn" type="button" data-wizard-next>${step === 0 ? 'Let’s go' : step === 4 ? 'Lock them in' : 'Next'}</button>
          </div></form>`;
        dialog.querySelector('[data-wizard-close]').addEventListener('click', () => { collect(); dialog.close(); });
        dialog.querySelector('[data-wizard-back]')?.addEventListener('click', () => { collect(); step -= 1; paint(); });
        dialog.querySelector('[data-wizard-next]').addEventListener('click', next);
        dialog.querySelectorAll('[data-goal-field]').forEach(field => field.addEventListener('input', collect));
        dialog.querySelector('.year-goals-wizard-body')?.scrollTo?.(0, 0);
        dialog.querySelector('[data-goal-field]')?.focus({ preventScroll: true });
      };
      const fail = message => {
        const target = dialog.querySelector('.year-goals-error');
        if (target) { target.textContent = message; target.hidden = false; } else notify(message, 'error');
      };
      async function next(event) {
        collect();
        if (step >= 1 && step <= 3) {
          const key = HORIZONS[step - 1].key;
          const first = draft[key][0].title.trim();
          const optional = key === '12m' && lockedBig;
          if (!first && !optional) return fail(key === '3m' ? 'Add at least one goal you can start this week.' : 'Write your goal first. A few words is enough.');
          if (draft[key].some(entry => entry.title.trim() && entry.title.trim().length < 3)) return fail('Make each goal at least a few letters long.');
        }
        if (step < 4) { step += 1; paint(); return; }
        if (busy) return;
        busy = true; event.currentTarget.disabled = true; event.currentTarget.textContent = 'Saving…';
        const firstTime = !existing.length;
        const payload = HORIZONS.flatMap(horizon => draft[horizon.key].filter(entry => entry.title.trim()).map(entry => ({ id: entry.id || null, horizon: horizon.key, title: entry.title.trim(), detail: (entry.detail || '').trim() })));
        try {
          data = await rpc(client, 'save_my_year_goals', { p_year: YEAR, p_goals: payload });
          clearDraft(userId);
          dialog.close();
          render();
          notify(firstTime ? `${YEAR} goals locked in. Go get them.` : 'Goals updated.');
        } catch (error) {
          event.currentTarget.disabled = false; event.currentTarget.textContent = 'Lock them in';
          notify(errorText(error), 'error');
        } finally { busy = false; }
      }
      dialog.addEventListener('close', () => { dialog.remove(); render(); }, { once: true });
      dialog.addEventListener('cancel', collect);
      document.body.append(dialog);
      paint();
      dialog.showModal();
    }

    (async () => {
      try {
        data = await rpc(client, 'get_my_year_goals', { p_year: YEAR });
        render();
      } catch (_) {
        // Goals are an extra: if they can't load, the home page carries on without them.
        if (current()) element.innerHTML = '';
      }
    })();
    return { destroy() { destroyed = true; } };
  }

  /* ---------- Coach: one rider's goals on the rider page ---------- */
  function mountCoach({ element, client, athleteId, athleteName = 'This rider', notify = () => {} } = {}) {
    if (!element || !client?.rpc || !athleteId) return { destroy() {} };
    let destroyed = false, data = null;
    const current = () => !destroyed && element.isConnected;
    function render() {
      if (!current()) return;
      const goals = data?.goals || [];
      const done = goals.filter(goal => goal.completed_at).length;
      const body = goals.length ? HORIZONS.map(horizon => {
        const list = goals.filter(goal => goal.horizon === horizon.key);
        return list.length ? `<div class="year-goals-group"><h3>${esc(horizon.short)}</h3>${list.map(goal => `<div class="year-goal-row ${goal.completed_at ? 'is-done' : ''}">
          <span class="year-goal-tick" aria-hidden="true">${goal.completed_at ? '✓' : ''}</span>
          <div><strong>${esc(goal.title)}</strong>${goal.detail ? `<small>${esc(goal.detail)}</small>` : ''}</div>
          <span class="year-goal-when">${goal.completed_at ? `Done ${esc(new Date(goal.completed_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}${Number(goal.points) ? ` · +${Number(goal.points)} pts` : ''}` : `by ${esc(dueLabel(goal.due_on))}`}</span>
          ${goal.completed_at ? `<button class="secondary-btn compact-btn" type="button" data-goal-reopen="${esc(goal.id)}">Reopen</button>` : ''}
        </div>`).join('')}</div>` : '';
      }).join('') : `<div class="empty compact-empty">${esc(athleteName)} hasn’t set ${YEAR} goals yet. The set-up card stays on their home page until they do.</div>`;
      element.innerHTML = `<section class="panel year-goals-coach" aria-label="${YEAR} goals">
        <div class="panel-head"><div><div class="panel-title">${YEAR} goals</div><div class="panel-meta">Private to ${esc(athleteName)} and their coaches${goals.length ? ` · ${done} of ${goals.length} done` : ''}</div></div></div>
        ${body}
        <form class="year-goals-note-form"><div class="field"><label for="year-goals-note">Your note to ${esc(athleteName)}</label><textarea id="year-goals-note" maxlength="600" placeholder="Shown on their goals card.">${esc(data?.coach_note || '')}</textarea></div><button class="secondary-btn compact-btn" type="submit">Save note</button></form>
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

  /* ---------- Coach: goal status next to each rider in the Riders tab ---------- */
  async function decorateRoster({ root, client } = {}) {
    const tags = root ? [...root.querySelectorAll('[data-year-goal-tag]')] : [];
    if (!tags.length || !client?.rpc) return;
    try {
      const rows = await rpc(client, 'get_team_year_goal_status', { p_year: YEAR });
      const byRider = new Map((rows || []).map(entry => [entry.athlete_id, entry]));
      for (const tag of tags) {
        if (!tag.isConnected) continue;
        const status = byRider.get(tag.dataset.yearGoalTag);
        if (!status) continue;
        const goals = Number(status.goals || 0), done = Number(status.done || 0);
        tag.textContent = goals ? `Goals ${done}/${goals}` : 'No goals yet';
        tag.classList.toggle('is-missing', !goals);
        tag.classList.toggle('is-complete', goals > 0 && done === goals);
        tag.hidden = false;
      }
    } catch (_) { /* Status is an extra; the roster works without it. */ }
  }

  window.JKCYearGoals = { mountRider, mountCoach, decorateRoster, celebrate, year: YEAR };
})();
