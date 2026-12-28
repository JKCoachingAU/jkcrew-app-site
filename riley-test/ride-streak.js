/* Weekly ride streak: weeks in a row with at least one logged session.
   Counted by the database (get_ride_streak). Recovery weeks pause it, and the week still in
   play never counts against the rider. Nothing here nags: it celebrates showing up. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const seenKey = userId => `jkc-ride-streak-seen-${userId}`;
  const readSeen = userId => { try { return JSON.parse(localStorage.getItem(seenKey(userId)) || '{}') || {}; } catch { return {}; } };
  const writeSeen = (userId, value) => { try { localStorage.setItem(seenKey(userId), JSON.stringify(value)); } catch { /* private mode: the celebration may repeat, nothing else is lost */ } };

  async function load(client, athleteId) {
    const { data, error } = await client.rpc('get_ride_streak', athleteId ? { p_athlete_id: athleteId } : {});
    if (error) throw error;
    return data || null;
  }

  const dotsHtml = weeks => `<div class="ride-streak-weeks" aria-hidden="true">${(weeks || []).map(week => `<i class="is-${esc(week.state)}"></i>`).join('')}</div>`;

  function statusLine(streak) {
    if (streak.paused) return 'Recovery mode: your streak is paused, not lost.';
    if (streak.week_done) return streak.current > 1 ? "This week's done. See you next week." : "This week's done. Ride next week to make it two.";
    const left = Number(streak.days_left) || 0;
    const when = left === 0 ? 'today' : `in the next ${plural(left + 1, 'day')}`;
    if (streak.current > 0) return `Log a ride ${when} to make it ${plural(streak.current + 1, 'week')}.`;
    if (streak.best > 0) return `Your best is ${plural(streak.best, 'week')}. Log a ride this week to start a new one.`;
    return 'Log a ride this week to start your streak.';
  }

  function cardHtml(streak) {
    const count = Number(streak.current) || 0;
    return `<section class="ride-streak-card${streak.week_done ? ' is-done' : ''}${streak.paused ? ' is-paused' : ''}" aria-label="Ride streak">
      <div class="ride-streak-count"><strong>${count}</strong><span>week${count === 1 ? '' : 's'}</span></div>
      <div class="ride-streak-copy">
        <div class="ride-streak-head"><b>Ride streak</b>${streak.best > count ? `<small>Best ${esc(streak.best)}</small>` : (count > 1 && streak.best === count ? '<small>Your best yet</small>' : '')}</div>
        <p>${esc(statusLine(streak))}</p>
        ${dotsHtml(streak.weeks)}
      </div>
    </section>`;
  }

  // One celebration per new streak length, the first time the rider sees it after logging the ride.
  function maybeCelebrate(userId, streak) {
    const count = Number(streak.current) || 0;
    if (!streak.week_done || count < 1) return;
    const seen = readSeen(userId);
    if (seen.week === streak.week_start) return;
    // First visit on this device: remember where they are without throwing confetti at an old streak.
    if (!seen.week && count > 1 && Number(streak.rides_this_week) > 1) { writeSeen(userId, { week: streak.week_start, count }); return; }
    if (document.querySelector('.year-goals-wizard, .year-goals-celebrate, dialog[open]')) return; // try again next time Home opens
    writeSeen(userId, { week: streak.week_start, count });
    const celebrate = window.JKCYearGoals?.celebrate;
    if (typeof celebrate !== 'function') return;
    const best = Number(streak.best) || 0;
    if (count === 1) {
      celebrate(best > 1
        ? { eyebrow: 'Ride streak', title: "You're back", line: `New streak started. Your best is ${plural(best, 'week')}: go and beat it.`, button: 'Let’s go' }
        : { eyebrow: 'Ride streak', title: 'Week 1 done', line: 'Ride again next week and your streak begins.', button: 'Nice' });
    } else {
      celebrate({ eyebrow: 'Ride streak', title: `${count} weeks in a row`, line: count >= best ? 'That is your best streak yet. Keep showing up.' : `Keep showing up. Your best is ${plural(best, 'week')}.`, button: 'Keep going' });
    }
  }

  function mountRider({ element, client, userId, isCurrent = () => true } = {}) {
    if (!element || !client || !userId) return;
    load(client, null).then(streak => {
      if (!streak || !element.isConnected || !isCurrent()) return;
      element.innerHTML = cardHtml(streak);
      maybeCelebrate(userId, streak);
    }).catch(() => { /* the streak is a bonus: Home works without it */ });
  }

  function mountCoach({ element, client, athleteId, athleteName = 'This rider', isCurrent = () => true } = {}) {
    if (!element || !client || !athleteId) return;
    load(client, athleteId).then(streak => {
      if (!streak || !element.isConnected || !isCurrent()) return;
      const count = Number(streak.current) || 0;
      const line = streak.paused ? 'Paused while in recovery mode.'
        : streak.week_done ? `${esc(athleteName)} has ridden this week.`
        : count > 0 ? `No ride logged yet this week. The streak ends if the week finishes without one.`
        : 'No ride logged yet this week.';
      element.innerHTML = `<section class="ride-streak-card is-coach${streak.week_done ? ' is-done' : ''}${streak.paused ? ' is-paused' : ''}" aria-label="Ride streak">
        <div class="ride-streak-count"><strong>${count}</strong><span>week${count === 1 ? '' : 's'}</span></div>
        <div class="ride-streak-copy"><div class="ride-streak-head"><b>Ride streak</b><small>Best ${esc(streak.best || 0)}</small></div><p>${line}</p>${dotsHtml(streak.weeks)}</div>
      </section>`;
    }).catch(() => {});
  }

  window.JKCRideStreak = { mountRider, mountCoach };
})();
