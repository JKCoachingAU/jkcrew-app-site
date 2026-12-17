-- Rider year goals (3, 6 and 12 month), private to the rider and the coaches of
-- their own team. Parents and other teams never see them.
--
-- The tables have no direct access for app users: every read and write goes
-- through the functions below, which check who is asking. Completing a goal
-- quietly adds all-time points (the rider is not told beforehand); the
-- "All-time score correction" reason keeps those points out of the weekly
-- leaderboard and battles, exactly like existing all-time corrections.

create table if not exists public.rider_year_goals (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  goal_year integer not null check (goal_year between 2026 and 2100),
  horizon text not null check (horizon in ('12m', '6m', '3m')),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  detail text not null default '' check (char_length(detail) <= 280),
  due_on date not null,
  completed_at timestamptz,
  points_awarded integer not null default 0,
  award_adjustment_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rider_year_goals_athlete_year_idx on public.rider_year_goals (athlete_id, goal_year);

create table if not exists public.rider_year_goal_notes (
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  goal_year integer not null check (goal_year between 2026 and 2100),
  coach_id uuid references public.profiles(id) on delete set null,
  note text not null default '' check (char_length(note) <= 600),
  updated_at timestamptz not null default now(),
  primary key (athlete_id, goal_year)
);

alter table public.rider_year_goals enable row level security;
alter table public.rider_year_goal_notes enable row level security;
revoke all on public.rider_year_goals from anon, authenticated;
revoke all on public.rider_year_goal_notes from anon, authenticated;

-- Who may see a rider's goals: the rider, or an approved coach of the same team.
create or replace function private.year_goals_can_view(p_athlete_id uuid)
returns boolean language sql stable set search_path to '' as $$
  select auth.uid() is not null
    and exists (select 1 from public.profiles rider where rider.id = p_athlete_id and rider.role::text = 'athlete')
    and (
      auth.uid() = p_athlete_id
      or (
        exists (select 1 from public.profiles me where me.id = auth.uid() and me.role::text in ('coach', 'admin'))
        and private.coach_access_approved()
        and private.jkcrew_same_team_profile(p_athlete_id)
      )
    );
$$;

create or replace function private.year_goals_is_coach_of(p_athlete_id uuid)
returns boolean language sql stable set search_path to '' as $$
  select auth.uid() is not null and auth.uid() <> p_athlete_id and private.year_goals_can_view(p_athlete_id);
$$;

create or replace function private.year_goals_payload(p_athlete_id uuid, p_year integer, p_for_coach boolean)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'year', p_year,
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'horizon', g.horizon, 'title', g.title, 'detail', g.detail, 'due_on', g.due_on,
        'completed_at', g.completed_at, 'created_at', g.created_at,
        'points', case when p_for_coach then g.points_awarded else null end
      ) order by case g.horizon when '12m' then 1 when '6m' then 2 else 3 end, g.created_at, g.id)
      from public.rider_year_goals g where g.athlete_id = p_athlete_id and g.goal_year = p_year
    ), '[]'::jsonb),
    'coach_note', coalesce((select n.note from public.rider_year_goal_notes n where n.athlete_id = p_athlete_id and n.goal_year = p_year), '')
  );
$$;

create or replace function private.year_goal_due_on(p_horizon text, p_year integer)
returns date language sql stable set search_path to '' as $$
  select case p_horizon
    when '12m' then make_date(p_year, 12, 31)
    when '6m' then case when current_date <= make_date(p_year, 6, 30) then make_date(p_year, 6, 30) else make_date(p_year, 12, 31) end
    else least(
      (date_trunc('quarter', greatest(current_date + 30, make_date(p_year, 1, 1))) + interval '3 months' - interval '1 day')::date,
      make_date(p_year, 12, 31))
  end;
$$;

-- Rider: read my goals.
create or replace function public.get_my_year_goals(p_year integer default 2027)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles me where me.id = auth.uid() and me.role::text = 'athlete') then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  return private.year_goals_payload(auth.uid(), p_year, false);
end $$;

-- Rider: save my goals. Finished goals are never changed here. A goal that is
-- past its date and still being chased moves to the next date when it is saved again.
create or replace function public.save_my_year_goals(p_year integer, p_goals jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rider uuid := auth.uid(); v_item jsonb; v_id uuid; v_horizon text; v_title text; v_detail text; v_keep uuid[] := '{}';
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
    if v_horizon is null or v_horizon not in ('12m', '6m', '3m') then raise exception 'Each goal needs a time frame.'; end if;
    if char_length(v_title) < 3 or char_length(v_title) > 140 then raise exception 'Each goal needs a short title (3 to 140 characters).'; end if;
    v_id := nullif(v_item->>'id', '')::uuid;
    if v_id is not null then
      update public.rider_year_goals g
      set title = v_title, detail = v_detail,
        due_on = case when g.due_on < current_date then private.year_goal_due_on(g.horizon, p_year) else g.due_on end,
        updated_at = now()
      where g.id = v_id and g.athlete_id = v_rider and g.goal_year = p_year and g.horizon = v_horizon and g.completed_at is null;
      if found then v_keep := v_keep || v_id; end if;
    else
      insert into public.rider_year_goals (athlete_id, goal_year, horizon, title, detail, due_on)
      values (v_rider, p_year, v_horizon, v_title, v_detail, private.year_goal_due_on(v_horizon, p_year))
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

-- Rider: mark one of my goals as done. Adds the hidden all-time points once.
-- Points need the goal to have been lived with for a while (7 days for a
-- 3-month goal, 30 for a 6-month goal, 60 for a 12-month goal) and are capped
-- per year, so they cannot be farmed with throwaway goals. A problem with the
-- points never stops the goal itself from being marked done.
create or replace function public.complete_my_year_goal(p_goal_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rider uuid := auth.uid(); v_year integer; v_goal public.rider_year_goals; v_points integer := 0; v_coach uuid; v_adjustment uuid;
  v_min_age interval; v_cap integer;
begin
  if v_rider is null or not exists (select 1 from public.profiles me where me.id = v_rider and me.role::text = 'athlete') then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  select g.goal_year into v_year from public.rider_year_goals g where g.id = p_goal_id and g.athlete_id = v_rider;
  if v_year is null then raise exception 'That goal was not found.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('year-goals:' || v_rider::text || ':' || v_year::text, 0));
  select * into v_goal from public.rider_year_goals g where g.id = p_goal_id and g.athlete_id = v_rider for update;
  if v_goal.id is null then raise exception 'That goal was not found.'; end if;
  if v_goal.completed_at is not null then
    return jsonb_build_object('already_done', true, 'points', 0, 'goals', private.year_goals_payload(v_rider, v_goal.goal_year, false));
  end if;

  v_min_age := case v_goal.horizon when '12m' then interval '60 days' when '6m' then interval '30 days' else interval '7 days' end;
  v_cap := case v_goal.horizon when '12m' then 3 when '6m' then 6 else 12 end;
  if v_goal.created_at <= now() - v_min_age
    and (select count(*) from public.rider_year_goals g
         where g.athlete_id = v_rider and g.goal_year = v_goal.goal_year and g.horizon = v_goal.horizon and g.points_awarded > 0) < v_cap
    and not exists (select 1 from private.rider_feature_access access where access.athlete_id = v_rider and access.features_disabled)
  then
    select link.coach_id into v_coach
    from public.coach_athletes link join public.profiles coach on coach.id = link.coach_id
    where link.athlete_id = v_rider and private.jkcrew_actor_approved(link.coach_id)
    order by coach.is_platform_owner desc nulls last, coach.created_at, coach.id limit 1;
    if v_coach is not null then
      begin
        insert into public.leaderboard_point_adjustments (athlete_id, coach_id, points, reason, week_start)
        select v_rider, v_coach, case v_goal.horizon when '12m' then 50 when '6m' then 25 else 10 end,
          'All-time score correction: ' || v_goal.goal_year::text || ' goal achieved', bounds.week_start_date
        from public.profiles rider cross join lateral public.jkcrew_week_bounds(coalesce(nullif(rider.country_code, ''), 'AU')) bounds
        where rider.id = v_rider
        returning id, points into v_adjustment, v_points;
      exception when others then
        v_adjustment := null;
      end;
    end if;
  end if;
  if v_adjustment is null then v_points := 0; end if;

  update public.rider_year_goals g
  set completed_at = now(), points_awarded = coalesce(v_points, 0), award_adjustment_id = v_adjustment, updated_at = now()
  where g.id = v_goal.id;

  return jsonb_build_object('already_done', false, 'points', coalesce(v_points, 0), 'goals', private.year_goals_payload(v_rider, v_goal.goal_year, false));
end $$;

-- Coach: read one rider's goals.
create or replace function public.get_rider_year_goals(p_athlete_id uuid, p_year integer default 2027)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.year_goals_is_coach_of(p_athlete_id) then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  return private.year_goals_payload(p_athlete_id, p_year, true);
end $$;

-- Coach: every rider on my team with their goals, for the one-page overview.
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
      'coach_note', private.year_goals_payload(rider.id, p_year, true) -> 'coach_note'
    ) order by rider.display_name, rider.id)
    from public.profiles rider
    where rider.role::text = 'athlete' and private.jkcrew_same_team_profile(rider.id)
  ), '[]'::jsonb);
end $$;

-- Coach: leave a note on a rider's goals.
create or replace function public.set_rider_year_goal_note(p_athlete_id uuid, p_year integer, p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not private.year_goals_is_coach_of(p_athlete_id) then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  if p_year is null or p_year not between 2026 and 2100 then raise exception 'Choose a valid year.'; end if;
  insert into public.rider_year_goal_notes (athlete_id, goal_year, coach_id, note, updated_at)
  values (p_athlete_id, p_year, auth.uid(), left(btrim(coalesce(p_note, '')), 600), now())
  on conflict (athlete_id, goal_year) do update set coach_id = excluded.coach_id, note = excluded.note, updated_at = now();
  return private.year_goals_payload(p_athlete_id, p_year, true);
end $$;

-- Coach: reopen a goal that was ticked off by mistake. Takes its points back.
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
    update public.rider_year_goals g set completed_at = null, points_awarded = 0, award_adjustment_id = null, updated_at = now() where g.id = v_goal.id;
  end if;
  return private.year_goals_payload(v_goal.athlete_id, v_goal.goal_year, true);
end $$;

revoke all on function public.get_my_year_goals(integer) from public, anon;
revoke all on function public.save_my_year_goals(integer, jsonb) from public, anon;
revoke all on function public.complete_my_year_goal(uuid) from public, anon;
revoke all on function public.get_rider_year_goals(uuid, integer) from public, anon;
revoke all on function public.get_team_year_goals(integer) from public, anon;
revoke all on function public.set_rider_year_goal_note(uuid, integer, text) from public, anon;
revoke all on function public.reopen_rider_year_goal(uuid) from public, anon;
grant execute on function public.get_my_year_goals(integer) to authenticated;
grant execute on function public.save_my_year_goals(integer, jsonb) to authenticated;
grant execute on function public.complete_my_year_goal(uuid) to authenticated;
grant execute on function public.get_rider_year_goals(uuid, integer) to authenticated;
grant execute on function public.get_team_year_goals(integer) to authenticated;
grant execute on function public.set_rider_year_goal_note(uuid, integer, text) to authenticated;
grant execute on function public.reopen_rider_year_goal(uuid) to authenticated;
-- The helpers are only ever called from the functions above.
revoke all on function private.year_goals_can_view(uuid) from public, anon, authenticated;
revoke all on function private.year_goals_is_coach_of(uuid) from public, anon, authenticated;
revoke all on function private.year_goals_payload(uuid, integer, boolean) from public, anon, authenticated;
revoke all on function private.year_goal_due_on(text, integer) from public, anon, authenticated;
