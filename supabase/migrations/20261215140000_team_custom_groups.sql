-- Coaches can add their own training groups (up to 8 per team) as well as rename the built-in ones.
-- Custom group ids look like g_ab12cd34 and are stored per team in coach_teams.custom_groups.

alter table public.coach_teams add column if not exists custom_groups jsonb not null default '[]'::jsonb;
alter table public.coach_teams drop constraint if exists coach_teams_custom_groups_array;
alter table public.coach_teams add constraint coach_teams_custom_groups_array check (jsonb_typeof(custom_groups) = 'array' and jsonb_array_length(custom_groups) <= 8);

alter table public.coach_athlete_groups drop constraint if exists coach_athlete_groups_group_name_check;
alter table public.coach_athlete_groups add constraint coach_athlete_groups_group_name_check
  check (group_name = any (array['monday','tuesday','wednesday','online','private','elite','beginner','contest_prep','injured']) or group_name ~ '^g_[a-z0-9]{8}$');
alter table public.coach_athletes drop constraint if exists coach_athletes_group_name_check;
alter table public.coach_athletes add constraint coach_athletes_group_name_check
  check (group_name = any (array['monday','tuesday','wednesday','online','private','elite','beginner','contest_prep','injured']) or group_name ~ '^g_[a-z0-9]{8}$');

create or replace function private.my_coach_team_for_groups()
returns uuid language plpgsql stable security definer set search_path to '' as $$
declare me public.profiles; team uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role::text not in ('coach', 'admin') then raise exception 'Coach sign-in required.' using errcode = '42501'; end if;
  if not private.jkcrew_actor_approved(me.id) then raise exception 'Approved coach access required.' using errcode = '42501'; end if;
  select m.team_id into team from private.coach_team_memberships m where m.coach_id = me.id and m.status = 'active';
  if team is null then raise exception 'Join a team first.' using errcode = '42501'; end if;
  return team;
end $$;
revoke all on function private.my_coach_team_for_groups() from public, anon, authenticated;

create or replace function private.clean_group_name(p_label text)
returns text language plpgsql immutable set search_path to '' as $$
declare clean text := nullif(regexp_replace(btrim(coalesce(p_label, '')), '\s+', ' ', 'g'), '');
begin
  if clean is not null and char_length(clean) > 30 then raise exception 'Keep group names to 30 characters.' using errcode = '22023'; end if;
  if clean ~ '[<>"`&]' then raise exception 'Group names can use letters, numbers and simple punctuation only.' using errcode = '22023'; end if;
  return clean;
end $$;
revoke all on function private.clean_group_name(text) from public, anon, authenticated;

create or replace function public.add_my_team_group(p_name text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare team uuid := private.my_coach_team_for_groups(); clean text := private.clean_group_name(p_name); groups jsonb;
begin
  if clean is null then raise exception 'Give the group a name.' using errcode = '22023'; end if;
  update public.coach_teams t
     set custom_groups = t.custom_groups || jsonb_build_array(jsonb_build_object('id', 'g_' || substr(md5(gen_random_uuid()::text), 1, 8), 'name', clean)),
         updated_at = now()
   where t.id = team
  returning t.custom_groups into groups;
  return groups;
exception when check_violation then
  raise exception 'A team can add up to 8 groups.' using errcode = '22023';
end $$;
revoke all on function public.add_my_team_group(text) from public, anon;
grant execute on function public.add_my_team_group(text) to authenticated;

create or replace function public.rename_my_team_group(p_group text, p_name text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare team uuid := private.my_coach_team_for_groups(); clean text := private.clean_group_name(p_name); groups jsonb;
begin
  if clean is null then raise exception 'Give the group a name.' using errcode = '22023'; end if;
  update public.coach_teams t
     set custom_groups = (select coalesce(jsonb_agg(case when g->>'id' = p_group then jsonb_build_object('id', g->>'id', 'name', clean) else g end order by ord), '[]'::jsonb)
                            from jsonb_array_elements(t.custom_groups) with ordinality as e(g, ord)),
         updated_at = now()
   where t.id = team and exists (select 1 from jsonb_array_elements(t.custom_groups) g where g->>'id' = p_group)
  returning t.custom_groups into groups;
  if groups is null then raise exception 'That group was not found.' using errcode = '22023'; end if;
  return groups;
end $$;
revoke all on function public.rename_my_team_group(text, text) from public, anon;
grant execute on function public.rename_my_team_group(text, text) to authenticated;

-- A custom group can be removed only once no rider in the team is in it.
create or replace function public.remove_my_team_group(p_group text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare team uuid := private.my_coach_team_for_groups(); groups jsonb;
begin
  if exists (
    select 1 from public.coach_athlete_groups cg
    join private.coach_team_memberships m on m.coach_id = cg.coach_id and m.team_id = team and m.status = 'active'
    where cg.group_name = p_group
  ) then raise exception 'Move the riders out of this group first.' using errcode = '22023'; end if;
  update public.coach_teams t
     set custom_groups = (select coalesce(jsonb_agg(g order by ord), '[]'::jsonb)
                            from jsonb_array_elements(t.custom_groups) with ordinality as e(g, ord) where g->>'id' <> p_group),
         updated_at = now()
   where t.id = team
  returning t.custom_groups into groups;
  return groups;
end $$;
revoke all on function public.remove_my_team_group(text) from public, anon;
grant execute on function public.remove_my_team_group(text) to authenticated;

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
    'ranking_label', case when head is null or coalesce(head_is_owner, false) then 'JKC' else left(coalesce(nullif(btrim(team.name), ''), 'Team'), 40) end,
    'group_labels', coalesce(team.group_labels, '{}'::jsonb),
    'custom_groups', coalesce(team.custom_groups, '[]'::jsonb)
  );
end $$;
revoke all on function public.get_my_team_settings() from public, anon;
grant execute on function public.get_my_team_settings() to authenticated;
