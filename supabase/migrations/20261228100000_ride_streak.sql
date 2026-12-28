-- Weekly ride streak: weeks in a row with at least one logged session.
-- Weeks run Monday to Sunday in the team's time zone. A week spent in recovery mode never
-- breaks the streak (it is skipped, not counted). The current week only counts against the
-- rider once it is over. Visible to the rider, their own team's coaches and linked parents.
create or replace function public.get_ride_streak(p_athlete_id uuid default null)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  rider uuid := coalesce(p_athlete_id, auth.uid());
  tz text;
  this_week date;
  first_week date;
  ride_weeks date[];
  wk date;
  has_ride boolean;
  is_paused boolean;
  run_length integer := 0;
  best integer := 0;
  current_streak integer := 0;
  rides_this_week integer := 0;
  recent jsonb := '[]'::jsonb;
  paused_now boolean := false;
begin
  if auth.uid() is null or rider is null then raise exception 'Sign in required.' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = rider and p.role::text = 'athlete') then
    raise exception 'Rider not found.' using errcode = '42501';
  end if;
  if not (
    auth.uid() = rider
    or (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role::text in ('coach', 'admin'))
        and private.coach_access_approved() and private.jkcrew_same_team_profile(rider))
    or (exists (select 1 from public.parent_athletes pa where pa.parent_id = auth.uid() and pa.athlete_id = rider)
        and private.jkcrew_same_team_profile(rider))
  ) then raise exception 'This record belongs to another private team.' using errcode = '42501'; end if;

  select t.timezone into tz from public.coach_teams t where t.id = private.jkcrew_profile_team_id(rider);
  if tz is null or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = tz) then tz := 'Australia/Brisbane'; end if;
  this_week := date_trunc('week', now() at time zone tz)::date;

  select coalesce(array_agg(distinct date_trunc('week', s.started_at at time zone tz)::date), '{}'::date[]),
         count(*) filter (where date_trunc('week', s.started_at at time zone tz)::date = this_week)
    into ride_weeks, rides_this_week
    from public.training_sessions s
    where s.athlete_id = rider and s.started_at <= now() and s.started_at > now() - interval '5 years';
  select min(w) into first_week from unnest(ride_weeks) w;
  select exists (select 1 from private.rider_recovery_episodes e where e.athlete_id = rider and e.closed_at is null) into paused_now;

  if first_week is not null then
    wk := first_week;
    while wk <= this_week loop
      has_ride := wk = any(ride_weeks);
      select exists (
        select 1 from private.rider_recovery_episodes e
        where e.athlete_id = rider
          and (e.created_at at time zone tz)::date < wk + 7
          and (coalesce(e.closed_at, now()) at time zone tz)::date >= wk
      ) into is_paused;
      if has_ride then
        run_length := run_length + 1;
        best := greatest(best, run_length);
      elsif is_paused or wk = this_week then
        null; -- recovery weeks and the week still in play never break a streak
      else
        run_length := 0;
      end if;
      if wk > this_week - 56 then
        recent := recent || jsonb_build_object('week_start', wk, 'state',
          case when has_ride then 'done' when is_paused then 'paused' when wk = this_week then 'open' else 'missed' end);
      end if;
      wk := wk + 7;
    end loop;
    current_streak := run_length;
  end if;

  return jsonb_build_object(
    'current', current_streak,
    'best', best,
    'week_done', rides_this_week > 0,
    'rides_this_week', rides_this_week,
    'paused', paused_now,
    'week_start', this_week,
    'days_left', 7 - extract(isodow from (now() at time zone tz))::integer,
    'weeks', recent
  );
end $function$;

revoke all on function public.get_ride_streak(uuid) from public, anon;
grant execute on function public.get_ride_streak(uuid) to authenticated;
