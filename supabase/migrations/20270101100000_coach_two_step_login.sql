-- Coaches with two-step login switched on must enter their code before team data opens.
-- Coaches without it are not affected.
create schema if not exists private;
create or replace function private.coach_session_verified()
returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce(auth.jwt()->>'aal','')='aal2'
    or not exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status::text='verified');
$function$;
revoke all on function private.coach_session_verified() from public, anon;
grant execute on function private.coach_session_verified() to authenticated, service_role;
create or replace function private.coach_access_approved()
returns boolean language sql stable security definer set search_path to ''
as $function$
  select auth.uid() is not null and exists (
    select 1 from public.profiles profile
    where profile.id=auth.uid() and (
      profile.role::text not in ('coach','admin')
      or ((profile.is_platform_owner
        or exists(select 1 from private.coach_account_access access
          where access.coach_id=profile.id and access.status='approved'))
        and private.coach_session_verified())
    )
  );
$function$;
create or replace function private.jkcrew_actor_approved(p_actor uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists(select 1 from public.profiles p where p.id=p_actor and (
    p.role::text not in ('coach','admin')
    or ((p.is_platform_owner or exists(
      select 1 from private.coach_account_access access where access.coach_id=p.id and access.status='approved'
    )) and (p_actor is distinct from auth.uid() or private.coach_session_verified()))
  ));
$function$;
create or replace function private.year_goals_is_coach_of(p_athlete_id uuid)
returns boolean language sql stable set search_path to ''
as $function$
  select auth.uid() is not null and auth.uid() <> p_athlete_id
    and private.coach_session_verified() and private.year_goals_can_view(p_athlete_id);
$function$;
do $migration$
declare fn regprocedure; def text; next_def text;
begin
  foreach fn in array array[
    'public.get_platform_coach_overview()'::regprocedure,
    'public.set_coach_access(uuid,text)'::regprocedure,
    'public.get_my_team_access()'::regprocedure
  ] loop
    def := pg_get_functiondef(fn);
    if position('coach_session_verified' in def) > 0 then continue; end if;
    next_def := regexp_replace(def, E'\nbegin\n', E'\nbegin\n  if not private.coach_session_verified() then raise exception ''Enter your two-step login code first.'' using errcode=''42501''; end if;\n');
    if next_def = def then raise exception 'Could not add the two-step check to %', fn; end if;
    execute next_def;
  end loop;
end $migration$;
