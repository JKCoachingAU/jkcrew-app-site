-- Term reports: the numbers come straight from what riders and coaches log, week by week.
-- Coaches add their own words; an exported report is kept so it can be downloaded again.
create table if not exists private.team_report_terms (
  team_id uuid not null references public.coach_teams(id) on delete cascade,
  term_key text not null check (term_key ~ '^[0-9]{4}-t[1-4]$'),
  starts_on date not null,
  ends_on date not null check (ends_on > starts_on and ends_on - starts_on <= 200),
  primary key (team_id, term_key)
);
create table if not exists private.term_reports (
  team_id uuid not null references public.coach_teams(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  term_key text not null check (term_key ~ '^[0-9]{4}-t[1-4]$'),
  coach jsonb not null default '{}'::jsonb,
  saved jsonb,
  saved_at timestamptz,
  saved_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (team_id, athlete_id, term_key)
);
alter table private.team_report_terms enable row level security;
alter table private.term_reports enable row level security;
revoke all on private.team_report_terms, private.term_reports from public, anon, authenticated;

-- The signed-in coach's own team, or nothing at all.
create or replace function private.my_report_team()
returns uuid language plpgsql stable security definer set search_path to ''
as $function$
declare v_team uuid;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and role::text in ('coach','admin')) or not private.jkcrew_actor_approved(auth.uid()) then
    raise exception 'Approved coach access required.' using errcode='42501';
  end if;
  select m.team_id into v_team from private.coach_team_memberships m where m.coach_id=auth.uid() and m.status='active' limit 1;
  if v_team is null then raise exception 'Join a team first.' using errcode='42501'; end if;
  return v_team;
end $function$;
create or replace function private.report_team_riders(p_team uuid)
returns setof uuid language sql stable security definer set search_path to ''
as $function$
  select p.id from public.profiles p where p.role::text='athlete' and exists(
    select 1 from public.coach_athletes c join private.coach_team_memberships m on m.coach_id=c.coach_id and m.status='active'
    where c.athlete_id=p.id and m.team_id=p_team);
$function$;
revoke all on function private.my_report_team(), private.report_team_riders(uuid) from public, anon, authenticated;

create or replace function public.get_report_terms()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_team uuid := private.my_report_team(); tz text;
begin
  tz := private.team_zone(v_team);
  return jsonb_build_object('today',(now() at time zone tz)::date,'zone',tz,
    'terms',coalesce((select jsonb_object_agg(t.term_key,jsonb_build_object('from',t.starts_on,'to',t.ends_on)) from private.team_report_terms t where t.team_id=v_team),'{}'::jsonb),
    'saved',coalesce((select jsonb_agg(jsonb_build_object('id',r.athlete_id,'name',p.display_name,'term',r.term_key,'at',r.saved_at) order by r.term_key desc,lower(p.display_name))
      from private.term_reports r join public.profiles p on p.id=r.athlete_id where r.team_id=v_team and r.saved is not null and r.athlete_id in (select private.report_team_riders(v_team))),'[]'::jsonb));
end $function$;

create or replace function public.set_report_term(p_term text, p_from date, p_to date)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_team uuid := private.my_report_team();
begin
  insert into private.team_report_terms(team_id,term_key,starts_on,ends_on) values(v_team,p_term,p_from,p_to)
    on conflict (team_id,term_key) do update set starts_on=excluded.starts_on,ends_on=excluded.ends_on;
end $function$;

create or replace function public.get_term_reports(p_term text, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_team uuid := private.my_report_team(); tz text; from_at timestamptz; to_at timestamptz; w0 date;
begin
  if p_term !~ '^[0-9]{4}-t[1-4]$' or p_from is null or p_to is null or p_to<=p_from or p_to-p_from>200 then raise exception 'Check the term dates.' using errcode='22023'; end if;
  tz := private.team_zone(v_team);
  from_at := p_from::timestamp at time zone tz; to_at := (p_to+1)::timestamp at time zone tz;
  w0 := date_trunc('week',p_from)::date;
  return (with riders as materialized (
      select p.id,p.display_name from public.profiles p where p.id in (select private.report_team_riders(v_team))
    ), land as materialized (
      select a.athlete_id,(a.created_at at time zone tz)::date as day,a.trick_name,a.category from public.trick_attempts a join riders r on r.id=a.athlete_id
      where a.status='landed' and a.created_at>=from_at and a.created_at<to_at
    ), pct as materialized (
      select x.athlete_id,x.landed,(x.created_at at time zone tz)::date as day,upper(regexp_replace(trim(w.trick_name),'\s+',' ','g')) as trick
      from public.percentage_attempts x join riders r on r.id=x.athlete_id join public.weekly_trick_assignments w on w.id=x.assignment_id where x.created_at>=from_at and x.created_at<to_at
    ), firsts as materialized (
      -- First time a trick was ever landed in the app. Foam pit, dailies, lines and counted tricks don't count as new.
      select f.athlete_id,f.trick,min(f.at) as at,bool_or(f.counts and f.at>=from_at and f.at<to_at) as counts from (
        select a.athlete_id,upper(regexp_replace(trim(a.trick_name),'\s+',' ','g')) as trick,a.created_at as at,a.category in ('one_bang','bonus','other') as counts
          from public.trick_attempts a join riders r on r.id=a.athlete_id where a.status='landed' and a.category<>'foam_pit' and a.created_at<to_at
        union all select h.athlete_id,upper(regexp_replace(trim(h.trick_name),'\s+',' ','g')),h.landed_at,false from public.tricktionary_landing_history h join riders r on r.id=h.athlete_id
          where h.landed_count>0 and h.category<>'foam_pit' and h.landed_at<from_at
        union all select o.athlete_id,upper(regexp_replace(trim(o.trick_name),'\s+',' ','g')),o.submitted_at,true from public.other_things_landed o join riders r on r.id=o.athlete_id
          where o.status='approved' and o.submitted_at<to_at
      ) f where f.trick<>'' group by 1,2
    ), fresh as materialized (
      select athlete_id,trick,(at at time zone tz)::date as day from firsts where counts and at>=from_at
    ), days as materialized (
      select distinct athlete_id,day from land union select athlete_id,day from pct
    ), weeks as materialized (
      select g::date as week from generate_series(w0::timestamp,p_to::timestamp,interval '7 days') g
    ), trust as materialized (
      select athlete_id,trick,count(*) as tries,count(*) filter(where landed) as hits,row_number() over(partition by athlete_id order by count(*) filter(where landed)::numeric/count(*) desc,count(*) desc,trick) as place
      from pct group by 1,2 having count(*)>=5
    ), todo as materialized (
      select w.athlete_id,upper(regexp_replace(trim(w.trick_name),'\s+',' ','g')) as trick,max(w.week_start) as last_week from public.weekly_trick_assignments w join riders r on r.id=w.athlete_id
      where w.category in ('one_bang','bonus','foam_pit') and w.week_start>=w0 and w.week_start<=p_to group by 1,2
    )
    select jsonb_build_object('term',p_term,'from',p_from,'to',p_to,'today',(now() at time zone tz)::date,'riders',coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'name',r.display_name,
      'days',(select count(*) from days d where d.athlete_id=r.id),
      'landings',(select count(*) from land l where l.athlete_id=r.id),
      'tries',(select count(*) from pct x where x.athlete_id=r.id),
      'hits',(select count(*) from pct x where x.athlete_id=r.id and x.landed),
      'fresh',coalesce((select jsonb_agg(f.trick order by f.day,f.trick) from fresh f where f.athlete_id=r.id),'[]'::jsonb),
      'trust',coalesce((select jsonb_agg(jsonb_build_object('trick',t.trick,'hits',t.hits,'tries',t.tries) order by t.place) from trust t where t.athlete_id=r.id and t.place<=6),'[]'::jsonb),
      'todo',coalesce((select jsonb_agg(q.trick) from (select t.trick from todo t where t.athlete_id=r.id and not exists(select 1 from firsts f where f.athlete_id=t.athlete_id and f.trick=t.trick) order by t.last_week desc,t.trick limit 9) q),'[]'::jsonb),
      'weeks',(select jsonb_agg(jsonb_build_object('week',k.week,'days',(select count(*) from days d where d.athlete_id=r.id and d.day>=k.week and d.day<k.week+7),
        'landings',(select count(*) from land l where l.athlete_id=r.id and l.day>=k.week and l.day<k.week+7),
        'fresh',(select count(*) from fresh f where f.athlete_id=r.id and f.day>=k.week and f.day<k.week+7)) order by k.week) from weeks k),
      'coach',coalesce((select t.coach from private.term_reports t where t.team_id=v_team and t.athlete_id=r.id and t.term_key=p_term),'{}'::jsonb),
      'before',(select jsonb_build_object('term',t.term_key,'ratings',t.coach->'ratings','strengths',t.coach->'strengths','building',t.coach->'building','focus',t.coach->'focus') from private.term_reports t
        where t.team_id=v_team and t.athlete_id=r.id and t.term_key<p_term and t.coach<>'{}'::jsonb order by t.term_key desc limit 1),
      'saved_at',(select t.saved_at from private.term_reports t where t.team_id=v_team and t.athlete_id=r.id and t.term_key=p_term)
    ) order by lower(r.display_name)),'[]'::jsonb)) from riders r);
end $function$;

create or replace function public.save_term_report(p_athlete uuid, p_term text, p_coach jsonb, p_saved jsonb default null)
returns timestamptz language plpgsql security definer set search_path to ''
as $function$
declare v_team uuid := private.my_report_team(); v_at timestamptz;
begin
  if not exists(select 1 from private.report_team_riders(v_team) x where x=p_athlete) then raise exception 'That rider isn''t on your team.' using errcode='42501'; end if;
  if jsonb_typeof(p_coach) is distinct from 'object' or pg_column_size(p_coach)>30000 or (p_saved is not null and (jsonb_typeof(p_saved)<>'object' or pg_column_size(p_saved)>80000)) then
    raise exception 'That report is too long to save.' using errcode='22023'; end if;
  insert into private.term_reports as t(team_id,athlete_id,term_key,coach,saved,saved_at,saved_by) values(v_team,p_athlete,p_term,p_coach,p_saved,case when p_saved is null then null else now() end,case when p_saved is null then null else auth.uid() end)
    on conflict (team_id,athlete_id,term_key) do update set coach=excluded.coach,updated_at=now(),
      saved=coalesce(excluded.saved,t.saved),saved_at=coalesce(excluded.saved_at,t.saved_at),saved_by=coalesce(excluded.saved_by,t.saved_by)
    returning t.saved_at into v_at;
  return v_at;
end $function$;

create or replace function public.get_saved_term_report(p_athlete uuid, p_term text)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_team uuid := private.my_report_team();
begin
  return (select t.saved from private.term_reports t where t.team_id=v_team and t.athlete_id=p_athlete and t.term_key=p_term and p_athlete in (select private.report_team_riders(v_team)));
end $function$;

revoke all on function public.get_report_terms(), public.set_report_term(text,date,date), public.get_term_reports(text,date,date), public.save_term_report(uuid,text,jsonb,jsonb), public.get_saved_term_report(uuid,text) from public, anon;
grant execute on function public.get_report_terms(), public.set_report_term(text,date,date), public.get_term_reports(text,date,date), public.save_term_report(uuid,text,jsonb,jsonb), public.get_saved_term_report(uuid,text) to authenticated;
