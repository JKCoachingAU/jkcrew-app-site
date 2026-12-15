-- Rankings show "JKC" for Coach JK's own crew and the team's own name for other teams.
create or replace function public.get_my_team_settings()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare team public.coach_teams; head uuid; head_is_owner boolean;
begin
  if auth.uid() is null then raise exception 'Sign in required.' using errcode = '42501'; end if;
  select * into team from public.coach_teams where id = private.jkcrew_profile_team_id(auth.uid());
  select m.coach_id into head from private.coach_team_memberships m
   where m.team_id = team.id and m.status = 'active' and m.role = 'head_coach'
   order by m.joined_at limit 1;
  select coalesce(p.is_platform_owner, false) into head_is_owner from public.profiles p where p.id = head;
  return jsonb_build_object(
    'team_id', team.id,
    'timezone', coalesce(team.timezone, 'Australia/Brisbane'),
    'country_code', coalesce(team.country_code, ''),
    'coach_name', case when head is null then 'Your coach' else private.jkcrew_coach_label(head) end,
    'ranking_label', case when head is null or coalesce(head_is_owner, false) then 'JKC' else left(coalesce(nullif(btrim(team.name), ''), 'Team'), 40) end
  );
end $$;
revoke all on function public.get_my_team_settings() from public, anon;
grant execute on function public.get_my_team_settings() to authenticated;
