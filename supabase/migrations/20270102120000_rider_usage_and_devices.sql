-- Rider app usage for their own coaches, and "your devices".
-- Keeps one row per rider per day: how many separate visits. Nothing about what they looked at.
create table if not exists private.app_usage_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  opens smallint not null default 1,
  last_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table private.app_usage_days enable row level security;
revoke all on private.app_usage_days from public, anon, authenticated;

create or replace function private.team_zone(p_team uuid)
returns text language sql stable security definer set search_path to ''
as $function$
  select coalesce((select t.timezone from public.coach_teams t join pg_catalog.pg_timezone_names n on n.name=t.timezone where t.id=p_team),'Australia/Brisbane');
$function$;
revoke all on function private.team_zone(uuid) from public, anon, authenticated;

create or replace function private.log_my_app_open()
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_day date;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and role::text='athlete') then return; end if;
  v_day := (now() at time zone private.team_zone(private.jkcrew_profile_team_id(auth.uid())))::date;
  insert into private.app_usage_days as u(user_id,day) values(auth.uid(),v_day)
    on conflict (user_id,day) do update set opens=least(u.opens+1,99),last_at=now() where u.last_at<now()-interval '25 minutes';
  delete from private.app_usage_days where user_id=auth.uid() and day<v_day-400;
exception when others then raise warning 'App usage skipped: %', sqlerrm;
end $function$;
revoke all on function private.log_my_app_open() from public, anon;
grant execute on function private.log_my_app_open() to authenticated, service_role;

create or replace function public.record_my_app_open()
returns timestamp with time zone language plpgsql set search_path to ''
as $function$begin perform private.require_coach_approval(); perform private.log_my_app_open(); return private.approved_62b81bdb56e8711d38afa178(); end;$function$;

create or replace function public.get_team_app_usage(p_week date default null)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_team uuid; tz text; wk date; this_week date; from_at timestamptz; to_at timestamptz; out jsonb;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and role::text in ('coach','admin')) or not private.jkcrew_actor_approved(auth.uid()) then
    raise exception 'Approved coach access required.' using errcode='42501';
  end if;
  select m.team_id into v_team from private.coach_team_memberships m where m.coach_id=auth.uid() and m.status='active' limit 1;
  if v_team is null then raise exception 'Join a team first.' using errcode='42501'; end if;
  tz := private.team_zone(v_team);
  this_week := date_trunc('week', now() at time zone tz)::date;
  wk := least(date_trunc('week', coalesce(p_week,this_week))::date, this_week);
  if wk < this_week-371 then wk := this_week-371; end if;
  from_at := (wk-49)::timestamp at time zone tz; to_at := (wk+7)::timestamp at time zone tz;
  with riders as (
    select p.id,p.display_name,p.last_app_opened_at,
      coalesce((select a.features_disabled from private.rider_feature_access a where a.athlete_id=p.id),false)
        or exists(select 1 from private.rider_recovery_episodes e where e.athlete_id=p.id and e.closed_at is null) as away
    from public.profiles p where p.role::text='athlete' and exists(
      select 1 from public.coach_athletes c join private.coach_team_memberships m on m.coach_id=c.coach_id and m.status='active'
      where c.athlete_id=p.id and m.team_id=v_team)
  ), ev as (
    select u.user_id as id,u.day,'open' as kind,u.opens::int as n from private.app_usage_days u join riders r on r.id=u.user_id where u.day>=wk-49 and u.day<wk+7
    union all select r.id,(r.last_app_opened_at at time zone tz)::date,'seen',1 from riders r where r.last_app_opened_at>=from_at and r.last_app_opened_at<to_at
    union all select s.athlete_id,(s.started_at at time zone tz)::date,'ride',1 from public.training_sessions s join riders r on r.id=s.athlete_id where s.started_at>=from_at and s.started_at<to_at
    union all select a.athlete_id,(a.completed_at at time zone tz)::date,'trick',1 from public.assignment_progress a join riders r on r.id=a.athlete_id where a.completed_at>=from_at and a.completed_at<to_at
    union all select h.athlete_id,(h.created_at at time zone tz)::date,'clip',1 from public.trick_help_requests h join riders r on r.id=h.athlete_id where h.created_at>=from_at and h.created_at<to_at
    union all select c.author_id,(c.created_at at time zone tz)::date,'chat',1 from public.crew_posts c join riders r on r.id=c.author_id where c.post_type='chat' and c.metadata->>'event_type' is null and c.created_at>=from_at and c.created_at<to_at
  ), per as (
    select r.id,r.display_name,r.last_app_opened_at,r.away,
      (select jsonb_agg((select case when count(*)=0 then 0 when bool_or(e.kind in ('open','seen','clip','chat')) then 2 else 1 end from ev e where e.id=r.id and e.day=d::date) order by d)
        from generate_series(wk::timestamp,(wk+6)::timestamp,interval '1 day') d) as days,
      (select coalesce(sum(e.n),0) from ev e where e.id=r.id and e.kind='open' and e.day>=wk) as visits,
      (select count(distinct e.day) from ev e where e.id=r.id and e.day>=wk) as active_days,
      (select count(distinct e.day) from ev e where e.id=r.id and e.day>=wk-7 and e.day<wk) as prev_days,
      (select count(distinct e.day) from ev e where e.id=r.id and e.kind='ride' and e.day>=wk) as rides,
      (select count(*) from ev e where e.id=r.id and e.kind='trick' and e.day>=wk) as tricks,
      (select count(*) from ev e where e.id=r.id and e.kind='clip' and e.day>=wk) as clips,
      (select count(*) from ev e where e.id=r.id and e.kind='chat' and e.day>=wk) as chats
    from riders r
  )
  select jsonb_build_object('week_start',wk,'this_week',this_week,'today',(now() at time zone tz)::date,
    'since',(select min(u.day) from private.app_usage_days u join riders r on r.id=u.user_id),
    'riders',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',display_name,'last_open',last_app_opened_at,'away',away,'days',days,'visits',visits,
      'active_days',active_days,'prev_days',prev_days,'rides',rides,'tricks',tricks,'clips',clips,'chats',chats) order by active_days desc,visits desc,lower(display_name)) from per),'[]'::jsonb),
    'weeks',(select jsonb_agg(jsonb_build_object('week',w::date,'active',(select count(distinct e.id) from ev e where e.day>=w::date and e.day<w::date+7)) order by w)
      from generate_series((wk-49)::timestamp,wk::timestamp,interval '7 days') w)) into out;
  return out;
end $function$;

create or replace function public.get_my_devices()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode='42501'; end if;
  if exists(select 1 from public.profiles where id=auth.uid() and role::text in ('coach','admin')) and not private.coach_session_verified() then
    raise exception 'Use Face ID first.' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('agent',left(coalesce(s.user_agent,''),300),'since',s.created_at,
      'last',greatest(s.created_at,coalesce(s.refreshed_at at time zone 'utc',s.created_at)),'current',s.id::text=coalesce(auth.jwt()->>'session_id',''))
      order by (s.id::text=coalesce(auth.jwt()->>'session_id','')) desc,greatest(s.created_at,coalesce(s.refreshed_at at time zone 'utc',s.created_at)) desc),'[]'::jsonb)
    from auth.sessions s where s.user_id=auth.uid() and (s.not_after is null or s.not_after>now()));
end $function$;

revoke all on function public.get_team_app_usage(date), public.get_my_devices() from public, anon;
grant execute on function public.get_team_app_usage(date), public.get_my_devices() to authenticated;
