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
  const AREAS = [
    { key: 'air', label: 'Air awareness', hint: 'Knowing where you are in the air' },
    { key: 'consistency', label: 'Consistency', hint: 'Landing it every time, not just once' },
    { key: 'runs', label: 'Run building', hint: 'Linking tricks into a full run' },
    { key: 'nerves', label: 'Comp nerves', hint: 'Riding your best when it counts' },
  ];
  const halfwayMonth = () => (Date.now() <= new Date(`${YEAR}-06-30T23:59:59`).getTime() ? 'June' : 'December');
  const BRIEFS = {
    rating: {
      step: 'Step 1 of 4', title: 'Where are you right now?',
      why: 'Score yourself out of 10. Be honest, nobody is judging. Your coach scores you too, and the biggest gaps are the best places to aim a goal.',
    },
    '12m': {
      step: 'Step 2 of 4', title: `Your big goal for ${YEAR}`,
      why: () => 'This is the one you’d be stoked to say you did by December. It should feel a bit scary. Everything else you set today is a step towards it. Chasing more than one? Add up to three.',
      examples: ['Drop in on the big quarter on my own', 'Make finals at Nationals'],
      titleLabel: index => (index ? `Big goal ${index + 1}` : `My big goal for ${YEAR}`),
      placeholder: index => ['Land a 360 tailwhip in a comp run', 'Make finals at Nationals', 'Ride the whole park without stopping'][index] || '',
      detailLabel: 'Why it matters to me', detailHint: 'One line is plenty.',
      missing: 'Write your big goal first. A few words is enough.',
    },
    '6m': {
      step: 'Step 3 of 4', title: 'The halfway mark',
      why: () => `December is a long way off. A halfway goal shows you in ${halfwayMonth()} if you’re on track, with time left to change the plan. More than one big goal? Set a halfway mark for each.`,
      examples: ['Drop in on the mini ramp 5 times in a row', '360 tailwhip to the resi, 5 landed in one session'],
      titleLabel: index => (index ? `Halfway goal ${index + 1}` : `By the end of ${halfwayMonth()} I will`),
      placeholder: index => ['360 tailwhip to the resi, 5 in one session', 'Ride my first comp', 'Land it on the box, not just the resi'][index] || '',
      detailLabel: 'How I’ll know I’ve done it', detailHint: 'Something you or your coach can see or count.',
      missing: 'Write your halfway goal first. A few words is enough.',
    },
    '3m': {
      step: 'Step 4 of 4', title: 'What you start now',
      why: () => 'Small goals are where the work gets done. Tick these off and the big ones get closer. Set up to five. Fewer is fine.',
      examples: ['Ride 2 sessions every week', 'Tailwhip over the box, 3 clean in one session'],
      lead: 'In the next 3 months I will',
      titleLabel: index => `Goal ${index + 1}${index ? ' (optional)' : ''}`,
      placeholder: index => ['Tailwhip over the box, 3 clean in a session', 'Ride 3 sessions every week', 'Send coach one clip a week', 'Stretch after every session', 'Learn one new trick on the resi'][index] || '',
      detailLabel: '', detailHint: '',
      missing: 'Add at least one goal you can start this week.',
    },
  };
  // Younger riders: three short steps, one goal each, plain words, no extras.
  const SIMPLE = {
    '12m': { step: 'Step 1 of 3', title: 'My big goal this year', why: 'Pick one thing you really want to do on your bike by the end of the year. It can be big. That’s the point.', examples: ['Drop in on the big quarter by myself', 'Do a 180 on the box'], titleLabel: () => 'This year I want to', placeholder: () => 'Drop in on the big quarter by myself', detailLabel: 'Why I want it', detailHint: 'One line is plenty.', missing: 'Write your big goal first. A few words is enough.' },
    '6m': { step: 'Step 2 of 3', title: 'Halfway there', why: 'What would show you’re on the way by the middle of the year? Something a bit smaller than the big goal.', examples: ['Drop in on the mini ramp 5 times in a row', 'Ride the whole park without putting a foot down'], titleLabel: () => 'By the middle of the year I will', placeholder: () => 'Drop in on the mini ramp 5 times in a row', detailLabel: '', detailHint: '', missing: 'Write your halfway goal first. A few words is enough.' },
    '3m': { step: 'Step 3 of 3', title: 'This term', why: 'Little goals you can start at your next session. Tick them off as you go.', examples: ['Ride 2 sessions every week', 'Pump the whole mini ramp'], lead: 'This term I will', titleLabel: index => `Goal ${index + 1}${index ? ' (optional)' : ''}`, placeholder: index => ['Ride 2 sessions every week', 'Pump the whole mini ramp'][index] || '', detailLabel: '', detailHint: '', missing: 'Add one goal you can start at your next session.' },
  };
  const EXTRA_FIELDS = {
    '12m': ['dream', 'minimum', 'process', 'obstacle', 'plan', 'event_id'],
    '6m': ['process', 'obstacle', 'plan', 'event_id'],
    '3m': ['obstacle', 'plan'],
  };
  const EXTRA_LABELS = {
    dream: { label: 'Dream version (if everything goes right)', placeholder: 'Podium at Nationals', max: 140 },
    minimum: { label: 'Minimum I’d still be proud of', placeholder: 'Land my full run clean at Nationals', max: 140 },
    process: { label: 'What I’ll do every week to get there', placeholder: 'Two filmed comp-run practices a week', max: 160 },
    obstacle: { label: 'What’s most likely to stop me?', placeholder: 'Getting nervous and pulling out of the run', max: 160 },
    plan: { label: 'If that happens, I will', placeholder: 'Breathe, drop to my safe run, finish it', max: 160 },
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const dayMonth = value => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  };
  const dueLabel = value => dayMonth(`${value}T00:00:00`);
  const daysLeft = value => Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000);
  const daysUntil = value => Math.ceil((new Date(value).getTime() - Date.now()) / 86400000);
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
  const seenKey = userId => `jkc-year-goals-seen-${YEAR}-${userId}`;
  const readSeen = userId => { try { return JSON.parse(localStorage.getItem(seenKey(userId)) || '{}'); } catch (_) { return {}; } };
  const writeSeen = (userId, seen) => { try { localStorage.setItem(seenKey(userId), JSON.stringify(seen)); } catch (_) {} };
  const hasExtras = goal => Boolean(goal.dream || goal.minimum || goal.process || goal.obstacle || goal.plan || goal.event_id);
  const ratingsDone = data => Object.keys(data?.ratings?.self || {}).length > 0;
  // Simple mode: set by the coach's rider level or age, and the rider can switch either way.
  const isSimple = () => { const seen = readSeen(store.userId); return typeof seen.simple === 'boolean' ? seen.simple : Boolean(store.data?.simple); };
  const setSimple = value => writeSeen(store.userId, { ...readSeen(store.userId), simple: value });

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
  const levelsLine = goal => {
    const parts = [];
    if (goal.dream) parts.push(`<b>Dream</b> ${esc(goal.dream)}`);
    if (goal.minimum) parts.push(`<b>Minimum</b> ${esc(goal.minimum)}`);
    return parts.length ? `<small class="year-goal-levels">${parts.join(' · ')}</small>` : '';
  };
  const extrasLines = (goal, { all = false } = {}) => {
    const lines = [levelsLine(goal)];
    if (goal.process) lines.push(`<small class="year-goal-extra"><i aria-hidden="true">↻</i>Every week: ${esc(goal.process)}</small>`);
    if ((all || goal.horizon === '3m') && goal.obstacle) lines.push(`<small class="year-goal-extra"><i aria-hidden="true">!</i>If ${esc(goal.obstacle.replace(/\.$/, ''))}${goal.plan ? `: ${esc(goal.plan)}` : ''}</small>`);
    if (all && goal.event_title) lines.push(`<small class="year-goal-extra"><i aria-hidden="true">▣</i>${esc(goal.event_title)} · ${esc(dayMonth(goal.event_at))}</small>`);
    return lines.join('');
  };
  const levelBadge = goal => goal.horizon === '12m' && goal.level_hit && goal.level_hit !== 'target' ? `<em class="year-goal-level-badge is-${goal.level_hit}">${goal.level_hit}</em>` : '';
  const proofLine = (goal, coachName) => {
    if (!goal.completed_at) return '';
    const what = goal.proof_kind === 'clip' ? 'Proof: clip' : goal.proof_kind === 'sessions' || goal.proof_kind === 'note' ? `Proof: ${esc(goal.proof_note)}` : 'No proof added';
    const status = goal.proof_confirmed_at ? `<span class="is-confirmed">${esc(coachName)} confirmed</span>` : `<span>waiting on ${esc(coachName)}</span>`;
    return `<small class="year-goal-proof">${what} · ${status}</small>`;
  };
  const nextComp = goals => goals.filter(goal => !goal.completed_at && goal.event_at && daysUntil(goal.event_at) >= 0)
    .sort((a, b) => new Date(a.event_at) - new Date(b.event_at))[0] || null;

  /* ---------- Rider: set-up pop-up, then a tracker card on Home ---------- */
  const store = { userId: '', data: null, loaded: false, fetchedAt: 0, loading: null, mounts: new Set(), dialog: null, closeDialog: null, deferred: false };
  let busy = false;

  function renderAll() {
    for (const mount of [...store.mounts]) {
      if (!mount.element.isConnected) { store.mounts.delete(mount); continue; }
      if (mount.current()) mount.render();
    }
  }

  function riderRow(goal, coachName) {
    const done = Boolean(goal.completed_at);
    const left = daysLeft(goal.due_on);
    const when = done ? 'Done' : left < 0 ? 'Past the date' : left <= 21 ? `${left} day${left === 1 ? '' : 's'} left` : `by ${dueLabel(goal.due_on)}`;
    return `<div class="year-goal-row ${done ? 'is-done' : ''}">
      <button class="year-goal-tick" type="button" data-goal-done="${esc(goal.id)}" ${done ? 'disabled' : ''} aria-label="${done ? 'Done' : `Mark “${esc(goal.title)}” as done`}">${done ? '✓' : ''}</button>
      <div><strong>${esc(goal.title)}${levelBadge(goal)}</strong>${goal.detail && !done ? `<small>${esc(goal.detail)}</small>` : ''}${done ? proofLine(goal, coachName) : extrasLines(goal)}</div>
      <span class="year-goal-when ${!done && left < 0 ? 'is-late' : ''}">${esc(when)}</span>
    </div>`;
  }

  function renderRider(mount) {
    const { element, coachName } = mount;
    const goals = store.data?.goals || [];
    if (!goals.length) {
      element.innerHTML = `<section class="year-goals-card year-goals-invite" aria-label="${YEAR} goals">
        <div><div class="eyebrow">${YEAR} goals</div><h2>Set your <span>${YEAR}</span> goals</h2>
        <p>Four steps. About five minutes. Only you and ${esc(coachName)} can see them.</p></div>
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
    const lateStep = late.length ? HORIZONS.findIndex(horizon => late.some(goal => goal.horizon === horizon.key)) + 2 : 2;
    const comp = nextComp(goals);
    const seen = readSeen(store.userId);
    const extrasPrompt = !isSimple() && !ratingsDone(store.data) && !goals.some(hasExtras) && !seen.extrasDismissed;
    element.innerHTML = `<section class="year-goals-card" aria-label="My ${YEAR} goals">
      <header><div><div class="eyebrow">Private · you and ${esc(coachName)}</div><h2>My <span>${YEAR}</span> goals</h2></div>
        <div class="year-goals-count"><strong>${done.length}</strong><small>of ${goals.length} done</small></div></header>
      <div class="year-goals-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${goals.length}" aria-valuenow="${done.length}"><i style="width:${Math.round(done.length / goals.length * 100)}%"></i></div>
      ${comp ? `<div class="year-goals-comp"><i aria-hidden="true">▣</i><span><strong>${esc(comp.event_title)}</strong> in ${daysUntil(comp.event_at)} day${daysUntil(comp.event_at) === 1 ? '' : 's'}${comp.process ? ` · this block: ${esc(comp.process)}` : ''}</span></div>` : ''}
      ${extrasPrompt ? `<div class="year-goals-next"><span><strong>New: rate yourself and add the extras.</strong> Dream and minimum levels, your weekly process, and a plan for what gets in the way.</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="1">Add them</button><button class="auth-text-btn" type="button" data-goals-dismiss-extras>Not now</button></div>` : ''}
      ${groupsHtml(collapse ? open : goals, goal => riderRow(goal, coachName))}
      ${late.length ? `<div class="year-goals-next is-late"><span><strong>Past the date.</strong> Still chasing ${late.length === 1 ? 'it' : 'them'}? Set a new date and keep going.</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="${lateStep}">Update my goals</button></div>` : ''}
      ${needsNext ? `<div class="year-goals-next"><span><strong>3-month goals done.</strong> Set the next ones while you’re on a roll.</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="4">Set next goals</button></div>` : ''}
      ${!open.length ? `<div class="year-goals-next"><span><strong>Every goal done.</strong> Massive year. Ready for a new one?</span><button class="secondary-btn compact-btn" type="button" data-goals-edit="2">Add a goal</button></div>` : ''}
      ${collapse ? `<details class="year-goals-done"><summary>Done so far (${done.length})</summary>${groupsHtml(done, goal => riderRow(goal, coachName))}</details>` : ''}
      ${store.data.coach_note ? `<p class="year-goals-note"><strong>${esc(coachName)}:</strong> ${esc(store.data.coach_note)}</p>` : ''}
      ${open.length ? '<footer><button class="auth-text-btn" type="button" data-goals-edit="2">Change my goals</button></footer>' : ''}
    </section>`;
    element.querySelectorAll('[data-goals-edit]').forEach(button => button.addEventListener('click', () => openWizard(mount, { startStep: Number(button.dataset.goalsEdit) })));
    element.querySelector('[data-goals-dismiss-extras]')?.addEventListener('click', () => { writeSeen(store.userId, { ...readSeen(store.userId), extrasDismissed: true }); renderAll(); });
    element.querySelectorAll('[data-goal-done]').forEach(button => button.addEventListener('click', () => confirmDone(mount, button.dataset.goalDone)));
    // A goal the coach has confirmed since the rider last looked: reveal the bonus.
    const newlyConfirmed = done.filter(goal => goal.proof_confirmed_at && !seen[goal.id]);
    if (newlyConfirmed.length && !document.querySelector('.year-goals-celebrate')) {
      newlyConfirmed.forEach(goal => { seen[goal.id] = true; });
      writeSeen(store.userId, seen);
      const goal = newlyConfirmed[0];
      celebrate({ eyebrow: `${coachName} confirmed it`, title: goal.title, line: newlyConfirmed.length > 1 ? `${coachName} confirmed ${newlyConfirmed.length} of your goals.` : 'Signed off by your coach. That one’s official.', points: newlyConfirmed.reduce((sum, entry) => sum + Number(entry.points || 0), 0), button: 'Let’s go' });
    }
  }

  async function recentClips(client) {
    try {
      const { data } = await client.from('trick_help_requests').select('id,question,created_at').eq('athlete_id', store.userId).order('created_at', { ascending: false }).limit(8);
      return Array.isArray(data) ? data : [];
    } catch (_) { return []; }
  }

  function confirmDone(mount, goalId) {
    const goal = (store.data?.goals || []).find(entry => entry.id === goalId);
    if (!goal || goal.completed_at || busy) return;
    const { client, coachName, notify } = mount;
    const big = goal.horizon === '12m' && (goal.dream || goal.minimum);
    const dialog = document.createElement('dialog');
    dialog.className = `year-goals-confirm ${isSimple() ? 'is-simple' : ''}`;
    dialog.innerHTML = `<div class="eyebrow">Be honest. This one’s for you.</div><h2>Did you do it?</h2><p>${esc(goal.title)}</p>
      ${big ? `<div class="year-goals-levels" role="radiogroup" aria-label="Which level did you reach?">
        ${goal.dream ? `<label><input type="radio" name="level" value="dream"><span><b>Dream</b>${esc(goal.dream)}</span></label>` : ''}
        <label><input type="radio" name="level" value="target" checked><span><b>Target</b>${esc(goal.title)}</span></label>
        ${goal.minimum ? `<label><input type="radio" name="level" value="minimum"><span><b>Minimum</b>${esc(goal.minimum)}</span></label>` : ''}
      </div>` : ''}
      <div class="year-goals-proof"><span class="year-goals-proof-label">Proof for ${esc(coachName)}</span>
        <div class="year-goals-proof-options">
          <button class="secondary-btn compact-btn" type="button" data-proof="clip">${isSimple() ? 'Add a clip' : 'Pick a clip'}</button>
          ${isSimple() ? '' : '<button class="secondary-btn compact-btn" type="button" data-proof="sessions">My session count</button><button class="secondary-btn compact-btn" type="button" data-proof="note">Write a note</button>'}
        </div>
        <div class="year-goals-proof-detail" hidden></div>
        <small class="year-goals-proof-chosen">${isSimple() ? `Got a video of it? Add it so ${esc(coachName)} can see. No video is okay too.` : `No proof yet. ${esc(coachName)} can still confirm it.`}</small>
      </div>
      <div class="year-goals-confirm-actions"><button class="secondary-btn" type="button" value="no">Not yet</button><button class="primary-btn" type="button" value="yes">Yes, I did it</button></div>`;
    const proof = { kind: 'none', requestId: null, note: '' };
    const chosen = dialog.querySelector('.year-goals-proof-chosen');
    const detail = dialog.querySelector('.year-goals-proof-detail');
    const setChosen = text => { chosen.textContent = text; dialog.querySelectorAll('[data-proof]').forEach(button => button.classList.toggle('active', button.dataset.proof === proof.kind)); };
    dialog.querySelectorAll('[data-proof]').forEach(button => button.addEventListener('click', async () => {
      const kind = button.dataset.proof;
      detail.hidden = false;
      if (kind === 'sessions') { proof.kind = 'sessions'; proof.requestId = null; detail.hidden = true; setChosen('Your Daily sessions from the last 4 weeks will be attached.'); return; }
      if (kind === 'note') {
        proof.kind = 'note'; proof.requestId = null;
        detail.innerHTML = '<input type="text" maxlength="200" placeholder="Landed it 3 times at Pizzey on Saturday" aria-label="Proof note">';
        const input = detail.querySelector('input');
        input.addEventListener('input', () => { proof.note = input.value.trim(); setChosen(proof.note ? 'Note added.' : 'Write a short note.'); });
        input.focus(); setChosen('Write a short note.'); return;
      }
      detail.innerHTML = '<p class="year-goals-private">Loading your clips…</p>';
      const clips = await recentClips(client);
      if (!dialog.isConnected) return;
      if (!clips.length) { detail.innerHTML = '<p class="year-goals-private">No clips yet. Send one through Coaching first, or pick another proof.</p>'; return; }
      detail.innerHTML = `<div class="year-goals-clip-list">${clips.map(clip => `<button type="button" data-clip="${esc(clip.id)}"><strong>${esc(clip.question || 'Clip')}</strong><small>${esc(dayMonth(clip.created_at))}</small></button>`).join('')}</div>`;
      detail.querySelectorAll('[data-clip]').forEach(entry => entry.addEventListener('click', () => {
        proof.kind = 'clip'; proof.requestId = entry.dataset.clip;
        detail.querySelectorAll('[data-clip]').forEach(other => other.classList.toggle('active', other === entry));
        setChosen(`Clip attached: ${entry.querySelector('strong').textContent}`);
      }));
    }));
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.querySelector('[value=no]').addEventListener('click', () => dialog.close());
    dialog.querySelector('[value=yes]').addEventListener('click', async event => {
      if (busy) return;
      const button = event.currentTarget;
      busy = true; button.disabled = true; button.textContent = 'Saving…';
      const level = dialog.querySelector('input[name=level]:checked')?.value || 'target';
      try {
        const result = await rpc(client, 'complete_my_year_goal', { p_goal_id: goalId, p_level: level, p_proof_kind: proof.kind, p_proof_request_id: proof.requestId, p_proof_note: proof.note });
        dialog.close();
        if (Array.isArray(result?.goals?.goals)) { store.data = result.goals; store.fetchedAt = Date.now(); }
        renderAll();
        celebrate({
          title: level === 'dream' ? `Dream level: ${goal.dream}` : level === 'minimum' ? goal.minimum : goal.title,
          line: goal.horizon === '12m' ? `You set it. You chased it. You got it done. ${coachName} will confirm it.` : `You said you would. You did. ${coachName} will confirm it.`,
        });
      } catch (error) {
        dialog.close();
        notify(errorText(error), 'error');
      } finally { busy = false; }
    });
    document.body.append(dialog);
    dialog.showModal();
  }

  // The guided set-up. `forced` is the first-time pop-up: no close button, and it
  // comes straight back if dismissed, until the goals are saved.
  // Steps: 0 intro · 1 rate yourself · 2 big goal · 3 halfway · 4 start now · 5 last look
  function openWizard(mount, { forced = false, startStep = 0 } = {}) {
    if (store.dialog) return;
    const { client, coachName, notify } = mount;
    const userId = store.userId;
    const existing = store.data?.goals || [];
    const events = Array.isArray(store.data?.events) ? store.data.events : [];
    const firstTime = !existing.length;
    const hasDone = key => existing.some(goal => goal.horizon === key && goal.completed_at);
    const blank = () => ({ id: '', title: '', detail: '', dream: '', minimum: '', process: '', obstacle: '', plan: '', event_id: '' });
    const fromGoal = goal => ({ id: goal.id, title: goal.title, detail: goal.detail || '', dream: goal.dream || '', minimum: goal.minimum || '', process: goal.process || '', obstacle: goal.obstacle || '', plan: goal.plan || '', event_id: goal.event_id || '' });
    const draft = { ratings: { ...(store.data?.ratings?.self || {}) } };
    for (const horizon of HORIZONS) {
      const current = existing.filter(goal => goal.horizon === horizon.key && !goal.completed_at).slice(0, horizon.max).map(fromGoal);
      draft[horizon.key] = current.length ? current : Array.from({ length: horizon.start }, blank);
    }
    if (firstTime) {
      const saved = readDraft(userId);
      if (saved?.ratings && typeof saved.ratings === 'object') draft.ratings = { ...saved.ratings };
      for (const horizon of HORIZONS) {
        const entries = Array.isArray(saved?.[horizon.key]) ? saved[horizon.key].slice(0, horizon.max) : [];
        if (entries.some(entry => String(entry?.title || '').trim())) {
          draft[horizon.key] = entries.map(entry => ({ ...blank(), ...Object.fromEntries(Object.keys(blank()).filter(key => key !== 'id').map(key => [key, String(entry?.[key] || '').slice(0, 280)])) }));
        }
      }
    }
    const LAST = 5;
    let simple = isSimple();
    const order = () => (simple ? [0, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5]);
    const briefFor = key => (simple ? SIMPLE[key] : BRIEFS[key]);
    let step = firstTime ? 0 : Math.max(1, Math.min(LAST, startStep || 2));
    if (simple && step === 1) step = 2;
    if (simple) for (const horizon of HORIZONS) { if (horizon.key === '3m' && draft['3m'].length > 2 && draft['3m'].every(entry => !entry.title)) draft['3m'] = draft['3m'].slice(0, 2); }
    let finished = false, saving = false, saveFailed = false;
    const dialog = document.createElement('dialog');
    dialog.className = `year-goals-wizard ${forced ? 'is-forced' : ''} ${simple ? 'is-simple' : ''}`;
    dialog.setAttribute('aria-label', `${YEAR} goals`);
    dialog.tabIndex = -1;

    const collect = () => {
      dialog.querySelectorAll('[data-goal-field]').forEach(field => {
        const [key, index, name] = field.dataset.goalField.split(':');
        const entry = draft[key]?.[Number(index)];
        if (entry) entry[name] = field.value;
      });
      dialog.querySelectorAll('[data-rating]').forEach(field => { draft.ratings[field.dataset.rating] = Number(field.value); });
      if (firstTime) writeDraft(userId, draft);
    };
    const fail = message => {
      const target = dialog.querySelector('.year-goals-error');
      if (!target) return notify(message, 'error');
      target.textContent = message; target.hidden = false;
      target.scrollIntoView?.({ block: 'nearest' });
    };
    const lowest = () => AREAS.filter(area => draft.ratings[area.key]).sort((a, b) => draft.ratings[a.key] - draft.ratings[b.key]).slice(0, 2);
    const reviewHtml = () => HORIZONS.map(horizon => {
      const filled = draft[horizon.key].filter(entry => entry.title.trim());
      return filled.length ? `<div class="year-goals-group"><h3>${esc(horizon.short)}</h3>${filled.map(entry => {
        const event = events.find(candidate => candidate.id === entry.event_id);
        return `<div class="year-goal-row"><span class="year-goal-tick" aria-hidden="true"></span><div><strong>${esc(entry.title.trim())}</strong>${entry.detail.trim() ? `<small>${esc(entry.detail.trim())}</small>` : ''}${extrasLines({ ...entry, horizon: horizon.key, event_title: event?.title || '', event_at: event?.due_at || '' }, { all: true })}</div></div>`;
      }).join('')}</div>` : '';
    }).join('');
    const extrasHtml = (key, index, entry) => {
      const fields = EXTRA_FIELDS[key];
      const open = fields.some(name => entry[name]);
      return `<details class="year-goals-extras" ${open ? 'open' : ''}><summary>Extras (optional)</summary>
        ${fields.filter(name => name !== 'event_id').map(name => `<div class="field"><label for="yg-${key}-${index}-${name}">${esc(EXTRA_LABELS[name].label)}</label><input id="yg-${key}-${index}-${name}" data-goal-field="${key}:${index}:${name}" maxlength="${EXTRA_LABELS[name].max}" value="${esc(entry[name])}" placeholder="${esc(EXTRA_LABELS[name].placeholder)}" autocomplete="off"></div>`).join('')}
        ${fields.includes('event_id') && events.length ? `<div class="field"><label for="yg-${key}-${index}-event">Comp this is for</label><select id="yg-${key}-${index}-event" data-goal-field="${key}:${index}:event_id"><option value="">Not tied to a comp</option>${events.map(event => `<option value="${esc(event.id)}" ${event.id === entry.event_id ? 'selected' : ''}>${esc(event.title)} · ${esc(dayMonth(event.due_at))}</option>`).join('')}</select></div>` : ''}
      </details>`;
    };
    const stepHtml = () => {
      if (step === 0 && simple) {
        return `<div class="eyebrow">${YEAR} goals</div><h2>What do you want to do on your bike in <span>${YEAR}</span>?</h2>
          <p>Three quick questions. Then your goals sit on your home page and you tick them off when you do them.</p>
          <ol class="year-goals-steps"><li><strong>Big goal</strong><span>For the whole year</span></li><li><strong>Halfway</strong><span>By the middle of the year</span></li><li><strong>This term</strong><span>What you start now</span></li></ol>
          <p class="year-goals-private">Only you and ${esc(coachName)} can see them. <button class="auth-text-btn" type="button" data-wizard-mode="full">Show me more options</button></p>`;
      }
      if (step === 0) {
        return `<div class="eyebrow">${YEAR} goals</div><h2>Let’s set your <span>${YEAR}</span> goals</h2>
          <p>Riders who know what they’re chasing progress faster. A goal gives every session a reason.</p>
          <ol class="year-goals-steps"><li><strong>Rate yourself</strong><span>Where you are now</span></li><li><strong>12 months</strong><span>Your big goal</span></li><li><strong>6 months</strong><span>The halfway mark</span></li><li><strong>3 months</strong><span>What you start now</span></li></ol>
          <p>About five minutes. They save to your home page so you can tick them off all year.</p>
          <p class="year-goals-private">Only you and ${esc(coachName)} can see your goals. <button class="auth-text-btn" type="button" data-wizard-mode="simple">Keep it simple</button></p>`;
      }
      if (step === 1) {
        const low = lowest();
        return `<div class="eyebrow">${esc(BRIEFS.rating.step)}</div><h2>${esc(BRIEFS.rating.title)}</h2>
          <div class="year-goals-brief"><strong>Why this matters</strong><p>${esc(BRIEFS.rating.why)}</p></div>
          <div class="year-goals-ratings">${AREAS.map(area => `<label class="year-goals-rating"><span><strong>${esc(area.label)}</strong><small>${esc(area.hint)}</small></span><output>${draft.ratings[area.key] || 5}</output><input type="range" min="1" max="10" step="1" value="${draft.ratings[area.key] || 5}" data-rating="${area.key}" aria-label="${esc(area.label)} out of 10"></label>`).join('')}</div>
          <p class="year-goals-lowest" ${low.length ? '' : 'hidden'}>Lowest: <strong>${low.map(area => esc(area.label.toLowerCase())).join(', ')}</strong>. Worth a goal each.</p>`;
      }
      if (step === LAST) {
        return `<div class="eyebrow">Last look</div><h2>${firstTime ? 'Lock them in' : 'Your goals'}</h2>
          <p>Read them out loud. If they make you want to go ride, they’re right.</p>${reviewHtml()}`;
      }
      const horizon = HORIZONS[step - 2], key = horizon.key, brief = briefFor(key);
      const bigGoals = key === '12m' || simple ? [] : draft['12m'].map(entry => entry.title.trim()).filter(Boolean);
      const low = key === '12m' && !simple ? lowest() : [];
      const maxEntries = simple ? (key === '3m' ? 2 : 1) : horizon.max;
      const fields = draft[key].map((entry, index) => `<div class="year-goals-entry">
          <div class="field"><label for="yg-${key}-${index}">${esc(brief.titleLabel(index))}</label>
            <div class="year-goals-entry-row"><input id="yg-${key}-${index}" data-goal-field="${key}:${index}:title" maxlength="140" value="${esc(entry.title)}" placeholder="${esc(brief.placeholder(index))}" autocomplete="off" enterkeyhint="next">
            ${draft[key].length > 1 ? `<button class="year-goals-remove" type="button" data-goal-remove="${key}:${index}" aria-label="Remove ${esc(brief.titleLabel(index))}">✕</button>` : ''}</div></div>
          ${brief.detailLabel ? `<div class="field"><label for="yg-${key}-${index}-d">${esc(brief.detailLabel)}</label><input id="yg-${key}-${index}-d" data-goal-field="${key}:${index}:detail" maxlength="280" value="${esc(entry.detail)}" placeholder="${esc(brief.detailHint)}" autocomplete="off" enterkeyhint="next"></div>` : ''}
          ${simple ? '' : extrasHtml(key, index, entry)}
        </div>`).join('');
      return `<div class="eyebrow">${esc(brief.step)}</div><h2>${esc(brief.title)}</h2>
        <div class="year-goals-brief"><strong>Why this matters</strong><p>${esc(typeof brief.why === 'function' ? brief.why() : brief.why)}</p>
          <div class="year-goals-example"><span>${brief.examples.length > 1 ? 'Examples' : 'Example'}</span>${brief.examples.map(example => `<em>${esc(example)}</em>`).join('')}</div></div>
        ${low.length ? `<div class="year-goals-towards"><span>Your lowest scores</span>${low.map(area => `<strong>${esc(area.label)} · ${draft.ratings[area.key]}/10</strong>`).join('')}</div>` : ''}
        ${bigGoals.length ? `<div class="year-goals-towards"><span>You’re working towards</span>${bigGoals.map(title => `<strong>${esc(title)}</strong>`).join('')}</div>` : ''}
        ${brief.lead ? `<p class="year-goals-label">${esc(brief.lead)}</p>` : ''}
        ${hasDone(key) ? '<p class="year-goals-private">You’ve already ticked one of these off. Add a new one if you want another to chase.</p>' : ''}
        ${fields}
        ${draft[key].length < maxEntries ? `<button class="secondary-btn compact-btn year-goals-add" type="button" data-goal-add="${key}">+ ${esc(horizon.add)}</button>` : ''}`;
    };
    const paint = (focusSelector = '') => {
      dialog.innerHTML = `<div class="year-goals-wizard-inner">
        ${forced ? '' : '<button class="year-goals-close" type="button" data-wizard-close aria-label="Close">✕</button>'}
        <div class="year-goals-dots" aria-hidden="true">${order().map(index => `<i class="${index <= step ? 'on' : ''}"></i>`).join('')}</div>
        <div class="year-goals-wizard-body">${stepHtml()}<p class="year-goals-error" role="alert" hidden></p></div>
        <div class="year-goals-wizard-actions">
          ${order().indexOf(step) > (firstTime ? 0 : 1) ? '<button class="secondary-btn" type="button" data-wizard-back>Back</button>' : '<span></span>'}
          <button class="primary-btn" type="button" data-wizard-next>${step === 0 ? 'Let’s go' : step === LAST ? (firstTime ? 'Lock them in' : 'Save goals') : 'Next'}</button>
        </div>
        ${forced && saveFailed ? '<button class="auth-text-btn year-goals-later" type="button" data-wizard-later>Can’t save right now? Finish later</button>' : ''}
      </div>`;
      dialog.querySelector('[data-wizard-close]')?.addEventListener('click', () => { collect(); finished = true; dialog.close(); });
      dialog.querySelector('[data-wizard-back]')?.addEventListener('click', () => { collect(); step = order()[order().indexOf(step) - 1]; paint(); });
      dialog.querySelector('[data-wizard-mode]')?.addEventListener('click', event => { simple = event.currentTarget.dataset.wizardMode === 'simple'; setSimple(simple); dialog.classList.toggle('is-simple', simple); paint(); });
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
      dialog.querySelectorAll('[data-rating]').forEach(field => field.addEventListener('input', () => {
        field.closest('.year-goals-rating').querySelector('output').textContent = field.value;
        collect();
        const low = lowest(), note = dialog.querySelector('.year-goals-lowest');
        if (note) { note.hidden = !low.length; note.innerHTML = `Lowest: <strong>${low.map(area => esc(area.label.toLowerCase())).join(', ')}</strong>. Worth a goal each.`; }
      }));
      const fields = [...dialog.querySelectorAll('[data-goal-field]')];
      fields.forEach((field, index) => {
        field.addEventListener('input', collect);
        field.addEventListener('change', collect);
        field.addEventListener('keydown', event => {
          if (event.key !== 'Enter' || event.isComposing || field.tagName === 'SELECT') return;
          event.preventDefault();
          const nextField = fields.slice(index + 1).find(candidate => candidate.offsetParent !== null);
          if (nextField) nextField.focus(); else next();
        });
      });
      const target = focusSelector ? dialog.querySelector(focusSelector) : null;
      if (target) target.focus();
      else { dialog.querySelector('.year-goals-wizard-body').scrollTop = 0; if (dialog.open) dialog.focus({ preventScroll: true }); }
    };
    async function next() {
      collect();
      if (saving) return;
      if (step >= 2 && step <= 4) {
        const key = HORIZONS[step - 2].key;
        const titles = draft[key].map(entry => entry.title.trim());
        if (!titles.some(Boolean) && !hasDone(key)) return fail(briefFor(key).missing);
        if (titles.some(title => title && title.length < 3)) return fail('Make each goal at least a few letters long.');
      }
      if (step < LAST) { step = order()[order().indexOf(step) + 1]; paint(); return; }
      const missing = HORIZONS.find(horizon => !draft[horizon.key].some(entry => entry.title.trim()) && !hasDone(horizon.key));
      if (missing) { step = HORIZONS.indexOf(missing) + 2; paint(); return fail(briefFor(missing.key).missing); }
      const button = dialog.querySelector('[data-wizard-next]');
      saving = true; button.disabled = true; button.textContent = 'Saving…';
      const payload = HORIZONS.flatMap(horizon => draft[horizon.key].filter(entry => entry.title.trim())
        .map(entry => ({ id: entry.id || null, horizon: horizon.key, title: entry.title.trim(), detail: (entry.detail || '').trim(), dream: (entry.dream || '').trim(), minimum: (entry.minimum || '').trim(), process: (entry.process || '').trim(), obstacle: (entry.obstacle || '').trim(), plan: (entry.plan || '').trim(), event_id: entry.event_id || null })));
      try {
        const ratings = Object.fromEntries(AREAS.map(area => [area.key, draft.ratings[area.key]]).filter(([, score]) => Number(score) >= 1));
        if (Object.keys(ratings).length) await rpc(client, 'save_my_year_ratings', { p_year: YEAR, p_ratings: ratings });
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
      if (!store.loaded || Date.now() - store.fetchedAt > 5000) {
        try {
          if (!store.loading) store.loading = rpc(client, 'get_my_year_goals', { p_year: YEAR }).finally(() => { store.loading = null; });
          const data = await store.loading;
          if (store.userId !== userId) return;
          if (!data || !Array.isArray(data.goals)) throw new Error('Unexpected goals answer');
          store.data = data; store.loaded = true; store.fetchedAt = Date.now();
        } catch (_) {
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
  const coachRow = (goal, { actions = false, onClip = '' } = {}) => {
    const proof = goal.completed_at ? (goal.proof_kind === 'clip' ? `Clip${onClip ? ` · <button class="auth-text-btn" type="button" data-goal-clip="${esc(goal.proof_request_id)}">Open</button>` : ''}` : goal.proof_kind === 'none' ? 'No proof' : esc(goal.proof_note)) : '';
    return `<div class="year-goal-row ${goal.completed_at ? 'is-done' : ''} ${goal.completed_at && !goal.proof_confirmed_at ? 'is-pending' : ''}">
      <span class="year-goal-tick" aria-hidden="true">${goal.completed_at ? '✓' : ''}</span>
      <div><strong>${esc(goal.title)}${levelBadge(goal)}</strong>${goal.detail ? `<small>${esc(goal.detail)}</small>` : ''}${extrasLines(goal, { all: true })}
        ${goal.completed_at ? `<small class="year-goal-proof">Proof: ${proof} · ${goal.proof_confirmed_at ? `<span class="is-confirmed">confirmed${Number(goal.points) ? ` · +${Number(goal.points)} pts` : ''}</span>` : '<span class="is-pending">waiting on you</span>'}</small>` : ''}</div>
      <span class="year-goal-when">${goal.completed_at ? `Done ${esc(dayMonth(goal.completed_at))}` : `by ${esc(dueLabel(goal.due_on))}`}</span>
      ${actions && goal.completed_at ? `<span class="year-goal-actions">${goal.proof_confirmed_at ? '' : `<button class="primary-btn compact-btn" type="button" data-goal-confirm="${esc(goal.id)}">Confirm</button>`}<button class="secondary-btn compact-btn" type="button" data-goal-reopen="${esc(goal.id)}">Reopen</button></span>` : ''}
    </div>`;
  };
  const ratingsTable = (ratings, { editable = false } = {}) => `<div class="year-goals-ratings-table">
    <div class="year-goals-ratings-head"><span></span><span>Rider</span><span>You</span></div>
    ${AREAS.map(area => { const self = ratings?.self?.[area.key], coach = ratings?.coach?.[area.key]; const gap = self && coach ? Math.abs(self - coach) : 0;
      return `<label class="year-goals-ratings-row ${gap >= 3 ? 'is-gap' : ''}"><span>${esc(area.label)}</span><span>${self || '–'}</span>${editable ? `<input type="number" min="1" max="10" inputmode="numeric" value="${coach || ''}" placeholder="–" data-coach-rating="${area.key}" aria-label="Your score for ${esc(area.label)}">` : `<span>${coach || '–'}</span>`}</label>`; }).join('')}
  </div>`;

  function mountCoach({ element, client, athleteId, athleteName = 'This rider', notify = () => {}, onOpenClip = null } = {}) {
    if (!element || !client?.rpc || !athleteId) return { destroy() {} };
    let destroyed = false, data = null;
    const current = () => !destroyed && element.isConnected;
    function render() {
      if (!current()) return;
      const wasOpen = Boolean(element.querySelector('.year-goals-coach > details')?.open);
      const goals = data?.goals || [];
      const done = goals.filter(goal => goal.completed_at).length;
      const pending = goals.filter(goal => goal.completed_at && !goal.proof_confirmed_at).length;
      element.innerHTML = `<section class="panel year-goals-team year-goals-coach" aria-label="${YEAR} goals">
        <details ${wasOpen ? 'open' : ''}><summary><div><div class="panel-title">${YEAR} goals</div><div class="panel-meta">Private to ${esc(athleteName)} and their coaches${goals.length ? ` · ${done} of ${goals.length} done` : ''}${pending ? ` · <b class="year-goal-tag is-pending">${pending} to confirm</b>` : ''}</div></div><span class="year-goals-team-toggle" aria-hidden="true"></span></summary>
        ${goals.length ? groupsHtml(goals, goal => coachRow(goal, { actions: true, onClip: onOpenClip ? '1' : '' })) : `<div class="empty compact-empty">${esc(athleteName)} hasn’t set ${YEAR} goals yet. The set-up pops up when they next open the app and stays until it’s done.</div>`}
        <form class="year-goals-ratings-form"><div class="year-goals-ratings-title">Out of 10 · rider’s score beside yours · big gaps are highlighted</div>${ratingsTable(data?.ratings, { editable: true })}<button class="secondary-btn compact-btn" type="submit">Save my scores</button></form>
        <form class="year-goals-note-form"><div class="field"><label for="year-goals-note">Your note to ${esc(athleteName)}</label><textarea id="year-goals-note" maxlength="600" placeholder="Shown on their goals card on Home.">${esc(data?.coach_note || '')}</textarea></div><button class="secondary-btn compact-btn" type="submit">Save note</button></form></details>
      </section>`;
      element.querySelector('.year-goals-note-form').addEventListener('submit', async event => {
        event.preventDefault();
        const button = event.currentTarget.querySelector('button');
        button.disabled = true;
        try { data = await rpc(client, 'set_rider_year_goal_note', { p_athlete_id: athleteId, p_year: YEAR, p_note: event.currentTarget.querySelector('textarea').value }); notify('Note saved.'); render(); }
        catch (error) { button.disabled = false; notify(errorText(error), 'error'); }
      });
      element.querySelector('.year-goals-ratings-form').addEventListener('submit', async event => {
        event.preventDefault();
        const button = event.currentTarget.querySelector('button[type=submit]');
        const ratings = {};
        event.currentTarget.querySelectorAll('[data-coach-rating]').forEach(input => { const score = Number(input.value); if (score >= 1 && score <= 10) ratings[input.dataset.coachRating] = score; });
        if (!Object.keys(ratings).length) return notify('Enter at least one score from 1 to 10.', 'error');
        button.disabled = true;
        try { data = await rpc(client, 'set_rider_year_ratings', { p_athlete_id: athleteId, p_year: YEAR, p_ratings: ratings }); notify('Scores saved.'); render(); }
        catch (error) { button.disabled = false; notify(errorText(error), 'error'); }
      });
      element.querySelectorAll('[data-goal-confirm]').forEach(button => button.addEventListener('click', async () => {
        button.disabled = true;
        try { data = await rpc(client, 'confirm_rider_year_goal', { p_goal_id: button.dataset.goalConfirm }); notify('Goal confirmed. The bonus is on its way to them.'); render(); }
        catch (error) { button.disabled = false; notify(errorText(error), 'error'); }
      }));
      element.querySelectorAll('[data-goal-reopen]').forEach(button => button.addEventListener('click', async () => {
        if (!await (window.jkcConfirm ? window.jkcConfirm('It goes back to not done and any points it earned are taken off.', { title: 'Reopen this goal?', confirmLabel: 'Reopen goal' }) : Promise.resolve(window.confirm('Reopen this goal? It goes back to not done and any points it earned are taken off.')))) return;
        button.disabled = true;
        try { data = await rpc(client, 'reopen_rider_year_goal', { p_goal_id: button.dataset.goalReopen }); notify('Goal reopened.'); render(); }
        catch (error) { button.disabled = false; notify(errorText(error), 'error'); }
      }));
      element.querySelectorAll('[data-goal-clip]').forEach(button => button.addEventListener('click', () => onOpenClip?.(button.dataset.goalClip)));
    }
    (async () => {
      try { data = await rpc(client, 'get_rider_year_goals', { p_athlete_id: athleteId, p_year: YEAR }); render(); }
      catch (_) { if (current()) element.innerHTML = ''; }
    })();
    return { destroy() { destroyed = true; } };
  }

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
        const goals = (rider.goals || []).length, done = (rider.goals || []).filter(goal => goal.completed_at).length, pending = Number(rider.awaiting_confirm || 0);
        if (!goals && rider.dashboard_only) continue;
        tag.textContent = pending ? `${pending} to confirm` : goals ? `Goals ${done}/${goals}` : 'No goals yet';
        tag.classList.toggle('is-missing', !goals);
        tag.classList.toggle('is-pending', pending > 0);
        tag.classList.toggle('is-complete', goals > 0 && done === goals && !pending);
        tag.hidden = false;
      }
      if (!element?.isConnected) return;
      const setUp = riders.filter(rider => (rider.goals || []).length);
      const waiting = riders.filter(rider => !(rider.goals || []).length && !rider.dashboard_only);
      const toConfirm = riders.reduce((sum, rider) => sum + Number(rider.awaiting_confirm || 0), 0);
      const total = setUp.length + waiting.length;
      if (!total) { element.innerHTML = ''; return; }
      element.innerHTML = `<section class="panel year-goals-team" aria-label="${YEAR} goals for your riders">
        <details>
          <summary><div><div class="panel-title">${YEAR} goals</div><div class="panel-meta">${setUp.length} of ${total} riders have set theirs${toConfirm ? ` · <b class="year-goal-tag is-pending">${toConfirm} to confirm</b>` : ''} · private to each rider and their coaches</div></div><span class="year-goals-team-toggle" aria-hidden="true"></span></summary>
          ${waiting.length ? `<p class="year-goals-team-missing"><strong>Still to set (${waiting.length}):</strong> ${waiting.map(rider => esc(rider.display_name)).join(', ')}</p>` : '<p class="year-goals-team-missing"><strong>Every rider has set their goals.</strong></p>'}
          <div class="year-goals-team-list">${setUp.sort((a, b) => Number(b.awaiting_confirm || 0) - Number(a.awaiting_confirm || 0)).map(rider => {
            const goals = rider.goals || [], done = goals.filter(goal => goal.completed_at).length, pending = Number(rider.awaiting_confirm || 0);
            const needsScores = !Object.keys(rider.ratings?.coach || {}).length && Object.keys(rider.ratings?.self || {}).length;
            return `<details class="year-goals-team-rider" ${pending ? 'open' : ''}><summary><strong>${esc(rider.display_name)}</strong><span class="year-goal-tag ${pending ? 'is-pending' : done === goals.length ? 'is-complete' : ''}">${pending ? `${pending} to confirm` : `${done} of ${goals.length} done`}</span></summary>
              ${groupsHtml(goals, coachRow)}
              ${Object.keys(rider.ratings?.self || {}).length ? ratingsTable(rider.ratings) : ''}
              ${needsScores ? '<p class="year-goals-team-missing">They’ve rated themselves. Add your scores on their rider page.</p>' : ''}
              ${rider.coach_note ? `<p class="year-goals-note"><strong>Your note:</strong> ${esc(rider.coach_note)}</p>` : ''}
              <button class="secondary-btn compact-btn" type="button" data-goals-open-rider="${esc(rider.athlete_id)}">Open rider${pending ? ' to confirm' : ''}</button>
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
