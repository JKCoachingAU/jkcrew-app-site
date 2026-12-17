-- Same team-privacy rule as before, evaluated once per query instead of once per row.
-- Each helper returns exactly the profiles for which the existing per-row check is true
-- (verified equal for every account before applying). Weekly-list reads: ~7s -> ~0.4s.
create or replace function private.jkcrew_my_team_profile_ids()
returns setof uuid language sql stable security definer set search_path to '' as $$
  select p.id from public.profiles p where private.jkcrew_same_team_profile(p.id);
$$;
create or replace function private.jkcrew_my_team_coach_ids()
returns setof uuid language sql stable security definer set search_path to '' as $$
  select p.id from public.profiles p where private.jkcrew_is_team_coach(p.id);
$$;
revoke all on function private.jkcrew_my_team_profile_ids() from public, anon;
revoke all on function private.jkcrew_my_team_coach_ids() from public, anon;
grant execute on function private.jkcrew_my_team_profile_ids() to authenticated, service_role;
grant execute on function private.jkcrew_my_team_coach_ids() to authenticated, service_role;

alter policy approved_team_coach_access on public.weekly_trick_assignments
  using (coach_id in (select private.jkcrew_my_team_coach_ids())
    and (athlete_id is null or athlete_id in (select private.jkcrew_my_team_profile_ids())));

alter policy team_privacy_guard on public.weekly_trick_assignments
  using ((athlete_id is not null or coach_id is not null)
    and (athlete_id is null or athlete_id in (select private.jkcrew_my_team_profile_ids()))
    and (coach_id is null or coach_id in (select private.jkcrew_my_team_profile_ids())));
