-- Two-step login for coaches.
--
-- A coach who has set up an authenticator app must enter its code before their
-- session can reach team data. The check lives in the two approval helpers that
-- every team policy and coach function already uses, so a stolen password alone
-- cannot read riders' data, even by calling the database directly.
--
-- Coaches who have not set it up yet keep working as before. Riders and parents
-- are not affected.

create schema if not exists private;

-- True when this session may act as a coach: either the code was entered
-- (assurance level aal2), or the account has no authenticator set up.
create or replace function private.coach_session_verified()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(auth.jwt()->>'aal','')='aal2'
    or not exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status::text='verified');
$function$;
revoke all on function private.coach_session_verified() from public, anon;
grant execute on function private.coach_session_verified() to authenticated, service_role;

create or replace function private.coach_access_approved()
returns boolean
language sql
stable
security definer
set search_path to ''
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

-- p_actor can be somebody else (a rider's coach, for example). The code check
-- applies only to the signed-in coach's own session.
create or replace function private.jkcrew_actor_approved(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists(select 1 from public.profiles p where p.id=p_actor and (
    p.role::text not in ('coach','admin')
    or ((p.is_platform_owner or exists(
      select 1 from private.coach_account_access access where access.coach_id=p.id and access.status='approved'
    )) and (p_actor is distinct from auth.uid() or private.coach_session_verified()))
  ));
$function$;

-- Season goals have their own coach check.
create or replace function private.year_goals_is_coach_of(p_athlete_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select auth.uid() is not null and auth.uid() <> p_athlete_id
    and private.coach_session_verified() and private.year_goals_can_view(p_athlete_id);
$function$;

-- The remaining coach functions did not pass through either helper for the
-- platform owner. Add the same check in front, leaving their bodies unchanged.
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
