-- Year goals, round two: self-rating, dream/target/minimum levels, a weekly
-- process line, an obstacle plan, a linked comp, and proof when a goal is
-- ticked off. Points now land when the coach confirms the proof, not on the tick.

alter table public.rider_year_goals
  add column if not exists dream text not null default '' check (char_length(dream) <= 140),
  add column if not exists minimum text not null default '' check (char_length(minimum) <= 140),
  add column if not exists process text not null default '' check (char_length(process) <= 160),
  add column if not exists obstacle text not null default '' check (char_length(obstacle) <= 160),
  add column if not exists plan text not null default '' check (char_length(plan) <= 160),
  add column if not exists event_id uuid references public.dashboard_items(id) on delete set null,
  add column if not exists level_hit text check (level_hit in ('dream', 'target', 'minimum')),
  add column if not exists proof_kind text not null default 'none' check (proof_kind in ('none', 'clip', 'sessions', 'note')),
  add column if not exists proof_request_id uuid references public.trick_help_requests(id) on delete set null,
  add column if not exists proof_note text not null default '' check (char_length(proof_note) <= 200),
  add column if not exists proof_confirmed_at timestamptz,
  add column if not exists proof_confirmed_by uuid references public.profiles(id) on delete set null;

create table if not exists public.rider_year_ratings (
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  goal_year integer not null check (goal_year between 2026 and 2100),
  rater_id uuid not null references public.profiles(id) on delete cascade,
  area text not null check (char_length(area) between 2 and 40),
  score integer not null check (score between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, goal_year, rater_id, area)
);
alter table public.rider_year_ratings enable row level security;
revoke all on public.rider_year_ratings from anon, authenticated;

create or replace function private.year_goal_ratings(p_athlete_id uuid, p_year integer)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'self', coalesce((select jsonb_object_agg(r.area, r.score) from public.rider_year_ratings r where r.athlete_id = p_athlete_id and r.goal_year = p_year and r.rater_id = p_athlete_id), '{}'::jsonb),
    'coach', coalesce((select jsonb_object_agg(r.area, r.score) from public.rider_year_ratings r where r.athlete_id = p_athlete_id and r.goal_year = p_year and r.rater_id <> p_athlete_id), '{}'::jsonb)
  );
$$;

-- Upcoming comps the caller's team can see, for the comp picker and countdown.
create or replace function private.year_goal_events()
returns jsonb language sql stable set search_path to '' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'due_at', e.due_at) order by e.due_at)
    from (
      select e.id, e.title, e.due_at from public.dashboard_items e
      where e.item_type = 'event' and e.completed = false
        and coalesce(e.end_at, e.due_at) >= now() and e.due_at <= now() + interval '14 months'
        and private.jkcrew_team_event_visible(e.id)
      order by e.due_at limit 20
    ) e
  ), '[]'::jsonb);
$$;

create or replace function private.year_goals_payload(p_athlete_id uuid, p_year integer, p_for_coach boolean)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'year', p_year,
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'horizon', g.horizon, 'title', g.title, 'detail', g.detail, 'due_on', g.due_on,
        'dream', g.dream, 'minimum', g.minimum, 'process', g.process, 'obstacle', g.obstacle, 'plan', g.plan,
        'event_id', g.event_id, 'event_title', (select e.title from public.dashboard_items e where e.id = g.event_id),
        'event_at', (select e.due_at from public.dashboard_items e where e.id = g.event_id),
        'completed_at', g.completed_at, 'created_at', g.created_at, 'level_hit', g.level_hit,
        'proof_kind', g.proof_kind, 'proof_request_id', g.proof_request_id, 'proof_note', g.proof_note,
        'proof_confirmed_at', g.proof_confirmed_at,
        'points', case when p_for_coach then g.points_awarded else null end
      ) order by case g.horizon when '12m' then 1 when '6m' then 2 else 3 end, g.created_at, g.id)
      from public.rider_year_goals g where g.athlete_id = p_athlete_id and g.goal_year = p_year
    ), '[]'::jsonb),
    'coach_note', coalesce((select n.note from public.rider_year_goal_notes n where n.athlete_id = p_athlete_id and n.goal_year = p_year), ''),
    'ratings', private.year_goal_ratings(p_athlete_id, p_year),
    'events', private.year_goal_events()
  );
$$;

create or replace function public.save_my_year_goals(p_year integer, p_goals jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rider uuid := auth.uid(); v_item jsonb; v_id uuid; v_horizon text; v_title text; v_detail text; v_keep uuid[] := '{}';
  v_dream text; v_minimum text; v_process text; v_obstacle text; v_plan text; v_event uuid;
begin
  if v_rider is null or not exists (select 1 from public.profiles me where me.id = v_rider and me.role::text = 'athlete') then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  if p_year is null or p_year not between 2026 and 2100 then raise exception 'Choose a valid year.'; end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) > 15 then raise exception 'Send a short list of goals.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('year-goals:' || v_rider::text || ':' || p_year::text, 0));

  for v_item in select * from jsonb_array_elements(p_goals) loop
    v_horizon := v_item->>'horizon';
    v_title := btrim(coalesce(v_item->>'title', ''));
    v_detail := left(btrim(coalesce(v_item->>'detail', '')), 280);
    v_dream := left(btrim(coalesce(v_item->>'dream', '')), 140);
    v_minimum := left(btrim(coalesce(v_item->>'minimum', '')), 140);
    v_process := left(btrim(coalesce(v_item->>'process', '')), 160);
    v_obstacle := left(btrim(coalesce(v_item->>'obstacle', '')), 160);
    v_plan := left(btrim(coalesce(v_item->>'plan', '')), 160);
    v_event := nullif(v_item->>'event_id', '')::uuid;
    if v_event is not null and not private.jkcrew_team_event_visible(v_event) then v_event := null; end if;
    if v_horizon is null or v_horizon not in ('12m', '6m', '3m') then raise exception 'Each goal needs a time frame.'; end if;
    if char_length(v_title) < 3 or char_length(v_title) > 140 then raise exception 'Each goal needs a short title (3 to 140 characters).'; end if;
    v_id := nullif(v_item->>'id', '')::uuid;
    if v_id is not null then
      update public.rider_year_goals g
      set title = v_title, detail = v_detail, dream = v_dream, minimum = v_minimum, process = v_process, obstacle = v_obstacle, plan = v_plan, event_id = v_event,
        due_on = case when g.due_on < current_date then private.year_goal_due_on(g.horizon, p_year) else g.due_on end,
        updated_at = now()
      where g.id = v_id and g.athlete_id = v_rider and g.goal_year = p_year and g.horizon = v_horizon and g.completed_at is null;
      if found then v_keep := v_keep || v_id; end if;
    else
      insert into public.rider_year_goals (athlete_id, goal_year, horizon, title, detail, due_on, dream, minimum, process, obstacle, plan, event_id)
      values (v_rider, p_year, v_horizon, v_title, v_detail, private.year_goal_due_on(v_horizon, p_year), v_dream, v_minimum, v_process, v_obstacle, v_plan, v_event)
      returning id into v_id;
      v_keep := v_keep || v_id;
    end if;
  end loop;

  delete from public.rider_year_goals g
  where g.athlete_id = v_rider and g.goal_year = p_year and g.completed_at is null and not (g.id = any (v_keep));

  if (select count(*) from public.rider_year_goals g where g.athlete_id = v_rider and g.goal_year = p_year and g.completed_at is null and g.horizon = '12m') > 3
    or (select count(*) from public.rider_year_goals g where g.athlete_id = v_rider and g.goal_year = p_year and g.completed_at is null and g.horizon = '6m') > 3
    or (select count(*) from public.rider_year_goals g where g.athlete_id = v_rider and g.goal_year = p_year and g.completed_at is null and g.horizon = '3m') > 5
    or (select count(*) from public.rider_year_goals g where g.athlete_id = v_rider and g.goal_year = p_year) > 40
  then raise exception 'That is too many goals at once. Keep up to three big goals, three 6-month goals and five 3-month goals.'; end if;

  return private.year_goals_payload(v_rider, p_year, false);
end $$;

-- Rider: rate myself.
create or replace function public.save_my_year_ratings(p_year integer, p_ratings jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rider uuid := auth.uid(); v_entry record;
begin
  if v_rider is null or not exists (select 1 from public.profiles me where me.id = v_rider and me.role::text = 'athlete') then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'object' then raise exception 'Send your scores.'; end if;
  for v_entry in select key, value from jsonb_each_text(p_ratings) loop
    if char_length(v_entry.key) between 2 and 40 and v_entry.value ~ '^[0-9]+$' and v_entry.value::integer between 1 and 10 then
      insert into public.rider_year_ratings (athlete_id, goal_year, rater_id, area, score, updated_at)
      values (v_rider, p_year, v_rider, v_entry.key, v_entry.value::integer, now())
      on conflict (athlete_id, goal_year, rater_id, area) do update set score = excluded.score, updated_at = now();
    end if;
  end loop;
  return private.year_goals_payload(v_rider, p_year, false);
end $$;

-- Rider: tick a goal off with the level reached and proof. No points yet.
drop function if exists public.complete_my_year_goal(uuid);
create or replace function public.complete_my_year_goal(p_goal_id uuid, p_level text default 'target', p_proof_kind text default 'none', p_proof_request_id uuid default null, p_proof_note text default '')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rider uuid := auth.uid(); v_goal public.rider_year_goals; v_note text := left(btrim(coalesce(p_proof_note, '')), 200); v_kind text := coalesce(p_proof_kind, 'none'); v_request uuid := p_proof_request_id; v_sessions integer;
begin
  if v_rider is null or not exists (select 1 from public.profiles me where me.id = v_rider and me.role::text = 'athlete') then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  select * into v_goal from public.rider_year_goals g where g.id = p_goal_id and g.athlete_id = v_rider for update;
  if v_goal.id is null then raise exception 'That goal was not found.'; end if;
  if v_goal.completed_at is not null then
    return jsonb_build_object('already_done', true, 'points', 0, 'goals', private.year_goals_payload(v_rider, v_goal.goal_year, false));
  end if;
  if v_kind not in ('none', 'clip', 'sessions', 'note') then v_kind := 'none'; end if;
  if v_kind = 'clip' then
    if v_request is null or not exists (select 1 from public.trick_help_requests r where r.id = v_request and r.athlete_id = v_rider) then v_kind := 'none'; v_request := null; end if;
  else v_request := null; end if;
  if v_kind = 'sessions' then
    select count(*) into v_sessions from public.training_sessions s where s.athlete_id = v_rider and s.started_at >= now() - interval '28 days';
    v_note := v_sessions::text || ' session' || case when v_sessions = 1 then '' else 's' end || ' in the last 4 weeks';
  end if;
  update public.rider_year_goals g
  set completed_at = now(), level_hit = case when g.horizon = '12m' and p_level in ('dream', 'target', 'minimum') then p_level else 'target' end,
    proof_kind = v_kind, proof_request_id = v_request, proof_note = v_note, updated_at = now()
  where g.id = v_goal.id;
  return jsonb_build_object('already_done', false, 'points', 0, 'goals', private.year_goals_payload(v_rider, v_goal.goal_year, false));
end $$;

-- Coach: rate a rider.
create or replace function public.set_rider_year_ratings(p_athlete_id uuid, p_year integer, p_ratings jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_entry record;
begin
  if not private.year_goals_is_coach_of(p_athlete_id) then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'object' then raise exception 'Send the scores.'; end if;
  for v_entry in select key, value from jsonb_each_text(p_ratings) loop
    if char_length(v_entry.key) between 2 and 40 and v_entry.value ~ '^[0-9]+$' and v_entry.value::integer between 1 and 10 then
      insert into public.rider_year_ratings (athlete_id, goal_year, rater_id, area, score, updated_at)
      values (p_athlete_id, p_year, auth.uid(), v_entry.key, v_entry.value::integer, now())
      on conflict (athlete_id, goal_year, rater_id, area) do update set score = excluded.score, rater_id = excluded.rater_id, updated_at = now();
    end if;
  end loop;
  return private.year_goals_payload(p_athlete_id, p_year, true);
end $$;

-- Coach: confirm a ticked-off goal. This is when the hidden points land.
create or replace function public.confirm_rider_year_goal(p_goal_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_goal public.rider_year_goals; v_points integer := 0; v_adjustment uuid; v_cap integer;
begin
  select * into v_goal from public.rider_year_goals g where g.id = p_goal_id for update;
  if v_goal.id is null or not private.year_goals_is_coach_of(v_goal.athlete_id) then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  if v_goal.completed_at is null then raise exception 'The rider has not ticked this goal off yet.'; end if;
  if v_goal.proof_confirmed_at is not null then return private.year_goals_payload(v_goal.athlete_id, v_goal.goal_year, true); end if;
  v_cap := case v_goal.horizon when '12m' then 3 when '6m' then 6 else 12 end;
  if v_goal.award_adjustment_id is null
    and (select count(*) from public.rider_year_goals g where g.athlete_id = v_goal.athlete_id and g.goal_year = v_goal.goal_year and g.horizon = v_goal.horizon and g.points_awarded > 0) < v_cap
    and not exists (select 1 from private.rider_feature_access access where access.athlete_id = v_goal.athlete_id and access.features_disabled)
  then
    begin
      insert into public.leaderboard_point_adjustments (athlete_id, coach_id, points, reason, week_start)
      select v_goal.athlete_id, auth.uid(),
        case v_goal.horizon when '12m' then case v_goal.level_hit when 'dream' then 75 when 'minimum' then 25 else 50 end when '6m' then 25 else 10 end,
        'All-time score correction: ' || v_goal.goal_year::text || ' goal achieved', bounds.week_start_date
      from public.profiles rider cross join lateral public.jkcrew_week_bounds(coalesce(nullif(rider.country_code, ''), 'AU')) bounds
      where rider.id = v_goal.athlete_id
      returning id, points into v_adjustment, v_points;
    exception when others then v_adjustment := null; v_points := 0; end;
  end if;
  update public.rider_year_goals g
  set proof_confirmed_at = now(), proof_confirmed_by = auth.uid(),
    points_awarded = case when v_adjustment is null then g.points_awarded else v_points end,
    award_adjustment_id = coalesce(v_adjustment, g.award_adjustment_id), updated_at = now()
  where g.id = v_goal.id;
  return private.year_goals_payload(v_goal.athlete_id, v_goal.goal_year, true);
end $$;

-- Reopen also clears the confirmation and proof.
create or replace function public.reopen_rider_year_goal(p_goal_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_goal public.rider_year_goals;
begin
  select * into v_goal from public.rider_year_goals g where g.id = p_goal_id for update;
  if v_goal.id is null or not private.year_goals_is_coach_of(v_goal.athlete_id) then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  if v_goal.completed_at is not null then
    if v_goal.award_adjustment_id is not null then
      delete from public.leaderboard_point_adjustments a where a.id = v_goal.award_adjustment_id and a.athlete_id = v_goal.athlete_id;
    end if;
    update public.rider_year_goals g set completed_at = null, level_hit = null, points_awarded = 0, award_adjustment_id = null,
      proof_kind = 'none', proof_request_id = null, proof_note = '', proof_confirmed_at = null, proof_confirmed_by = null, updated_at = now()
    where g.id = v_goal.id;
  end if;
  return private.year_goals_payload(v_goal.athlete_id, v_goal.goal_year, true);
end $$;

-- Team overview now carries ratings and how many ticks are waiting on the coach.
create or replace function public.get_team_year_goals(p_year integer default 2027)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or not private.coach_access_approved()
    or not exists (select 1 from public.profiles me where me.id = auth.uid() and me.role::text in ('coach', 'admin')) then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'athlete_id', rider.id,
      'display_name', rider.display_name,
      'dashboard_only', exists (select 1 from private.rider_feature_access access where access.athlete_id = rider.id and access.features_disabled),
      'goals', private.year_goals_payload(rider.id, p_year, true) -> 'goals',
      'coach_note', private.year_goals_payload(rider.id, p_year, true) -> 'coach_note',
      'ratings', private.year_goal_ratings(rider.id, p_year),
      'awaiting_confirm', (select count(*) from public.rider_year_goals g where g.athlete_id = rider.id and g.goal_year = p_year and g.completed_at is not null and g.proof_confirmed_at is null)
    ) order by rider.display_name, rider.id)
    from public.profiles rider
    where rider.role::text = 'athlete' and private.jkcrew_same_team_profile(rider.id)
  ), '[]'::jsonb);
end $$;

revoke all on function public.save_my_year_ratings(integer, jsonb) from public, anon;
revoke all on function public.complete_my_year_goal(uuid, text, text, uuid, text) from public, anon;
revoke all on function public.set_rider_year_ratings(uuid, integer, jsonb) from public, anon;
revoke all on function public.confirm_rider_year_goal(uuid) from public, anon;
grant execute on function public.save_my_year_ratings(integer, jsonb) to authenticated;
grant execute on function public.complete_my_year_goal(uuid, text, text, uuid, text) to authenticated;
grant execute on function public.set_rider_year_ratings(uuid, integer, jsonb) to authenticated;
grant execute on function public.confirm_rider_year_goal(uuid) to authenticated;
revoke all on function private.year_goal_ratings(uuid, integer) from public, anon, authenticated;
revoke all on function private.year_goal_events() from public, anon, authenticated;
