// "Needs you" on Coach HQ: a short list of things that are actually waiting on the coach.
// It shows nothing when nothing is waiting. Each source is optional: if one cannot be
// read, its row is left out rather than guessed.
(function () {
  "use strict";
  const DAY = 86400000, CLIP_DAYS = 3, QUIET_DAYS = 14, GONE_DAYS = 60, COMP_DAYS = 14;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const short = id => String(id).slice(0, 8);
  const names = list => list.length <= 3 ? list.join(", ") : `${list.slice(0, 3).join(", ")} +${list.length - 3} more`;
  const ageDays = (value, now) => Math.floor((now - new Date(value).getTime()) / DAY);

  // Days until an event's calendar day, not hours.
  function daysUntil(value, now) {
    const a = new Date(value), b = new Date(now);
    if (Number.isNaN(a.getTime())) return NaN;
    return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / DAY);
  }
  const soonEvents = (events, now) => (events || []).filter(event => { const days = daysUntil(event.due_at, now); return event.due_at && days >= 0 && days <= COMP_DAYS; });

  function collect({ roster = [], help = [], requests = [], goals = null, sessions = null, access = null, events = null, attendance = [], runs = null, dismissed = [], now = Date.now() } = {}) {
    const rider = new Map(roster.map(row => [row.id, row]));
    const accessOf = new Map((access || []).map(row => [row.athlete_id, row]));
    const away = id => Boolean(accessOf.get(id)?.features_disabled || accessOf.get(id)?.recovery_mode);
    const name = id => rider.get(id)?.display_name || "Rider";
    const out = [];

    const late = help.filter(row => ageDays(row.created_at, now) >= CLIP_DAYS).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (late.length) out.push({ key: `needs:clips:${late.length}:${short(late[0].id)}`, tone: "high", icon: "▶", view: "videoReviews",
      label: `${plural(late.length, "clip")} waiting on you`, detail: `Oldest: ${name(late[0].athlete_id)}, ${plural(ageDays(late[0].created_at, now), "day")} ago` });

    const confirm = (goals || []).filter(row => rider.has(row.athlete_id) && Number(row.awaiting_confirm) > 0);
    if (confirm.length) {
      const total = confirm.reduce((sum, row) => sum + Number(row.awaiting_confirm), 0);
      out.push({ key: `needs:goals:${confirm.map(row => `${short(row.athlete_id)}x${row.awaiting_confirm}`).sort().join(",")}`, tone: "medium", icon: "★",
        ...(confirm.length === 1 ? { athleteId: confirm[0].athlete_id } : { view: "crew" }),
        label: `${plural(total, "goal")} to confirm`, detail: `${names(confirm.map(row => name(row.athlete_id)))} ${confirm.length === 1 ? "says" : "say"} they got it` });
    }

    for (const event of runs && events ? soonEvents(events, now) : []) {
      const planned = new Set(runs.filter(run => run.contest_item_id === event.id).map(run => run.athlete_id));
      const missing = [...new Set(attendance.filter(row => row.event_id === event.id).map(row => row.athlete_id))].filter(id => rider.has(id) && !away(id) && !planned.has(id));
      if (!missing.length) continue;
      const days = daysUntil(event.due_at, now);
      out.push({ key: `needs:comp:${short(event.id)}:${missing.length}`, tone: "medium", icon: "⚑", view: "contests",
        label: `${event.title} ${days === 0 ? "is today" : days === 1 ? "is tomorrow" : `in ${days} days`}`, detail: `No run built: ${names(missing.map(name))}` });
    }

    // Riders who were logging and stopped. When most of the crew has stopped it is a
    // break (school holidays), so the row stays away until riders are back.
    if (sessions && access) {
      const last = new Map();
      for (const row of sessions) { const at = new Date(row.started_at).getTime(); if (rider.has(row.athlete_id) && !(last.get(row.athlete_id) >= at)) last.set(row.athlete_id, at); }
      const seen = [...last].filter(([id]) => !away(id));
      const active = seen.filter(([, at]) => now - at < QUIET_DAYS * DAY);
      const quiet = seen.filter(([, at]) => now - at >= QUIET_DAYS * DAY && now - at < GONE_DAYS * DAY).sort((a, b) => a[1] - b[1]);
      if (quiet.length && quiet.length <= active.length) out.push({ key: `needs:quiet:${quiet.map(([id]) => short(id)).sort().join(",")}`, tone: "low", icon: "…",
        ...(quiet.length === 1 ? { athleteId: quiet[0][0] } : { view: "crew" }),
        label: `${plural(quiet.length, "rider")} gone quiet`, detail: `Nothing logged for 2 weeks: ${names(quiet.map(([id]) => name(id)))}` });
    }

    if (requests.length) out.push({ key: `needs:requests:${requests.map(row => short(row.id)).sort().join(",")}`, tone: "low", icon: "+", scroll: "trick-requests-section",
      label: `${plural(requests.length, "trick request")}`, detail: `From ${names([...new Set(requests.map(row => name(row.athlete_id)))])}` });

    const hidden = new Set(dismissed);
    return out.filter(row => !hidden.has(row.key));
  }

  function html(rows = []) {
    if (!rows.length) return "";
    return `<section class="panel high-priority-panel needs-you" aria-label="Needs you"><div class="needs-you-head"><div class="panel-title">Needs you</div><div class="panel-meta">${rows.length} waiting</div></div><div class="priority-list">${rows.map(row => `<div class="priority-task-row">
      <button class="priority-task ${row.tone}" type="button" ${row.athleteId ? `data-open-student="${esc(row.athleteId)}"` : row.view ? `data-view="${esc(row.view)}"` : `data-command-scroll="${esc(row.scroll)}"`}><span aria-hidden="true">${row.icon}</span><b><strong>${esc(row.label)}</strong><small>${esc(row.detail)}</small></b><i aria-hidden="true">→</i></button>
      <button class="dismiss-task-btn" type="button" data-dismiss-task="${esc(row.key)}" aria-label="Hide ${esc(row.label)} for this week" title="Hide for this week">×</button>
    </div>`).join("")}</div></section>`;
  }

  const read = async (label, query) => {
    try { const { data, error } = await query; if (error) throw error; return Array.isArray(data) ? data : []; }
    catch (error) { console.warn(`Needs you: ${label} unavailable`, error); return null; }
  };
  async function load({ client, roster = [], year = 2027, now = Date.now() }) {
    const ids = roster.map(row => row.id);
    if (!client || !ids.length) return { goals: null, sessions: null, access: null };
    const [goals, sessions, access] = await Promise.all([
      read("goals", client.rpc("get_team_year_goals", { p_year: year })),
      read("sessions", client.from("training_sessions").select("athlete_id, started_at").in("athlete_id", ids).gte("started_at", new Date(now - GONE_DAYS * DAY).toISOString()).order("started_at", { ascending: false }).limit(1000)),
      read("rider access", client.rpc("get_rider_feature_access")),
    ]);
    return { goals, sessions, access };
  }
  async function loadRuns({ client, roster = [], events = [], now = Date.now() }) {
    const soon = soonEvents(events, now).map(event => event.id);
    if (!client || !soon.length || !roster.length) return [];
    return read("runs", client.from("run_plans").select("athlete_id, contest_item_id").in("contest_item_id", soon).in("athlete_id", roster.map(row => row.id)).is("archived_at", null));
  }

  window.JKCoachNeeds = { collect, html, load, loadRuns };
})();
