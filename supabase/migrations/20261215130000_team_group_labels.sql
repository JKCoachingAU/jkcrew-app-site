-- Coaches can rename their team's training groups (Monday Team -> "Podium squad").
-- Group ids stay fixed; only the names shown in the app change, per team.

alter table public.coach_teams add column if not exists group_labels jsonb not null default '{}'::jsonb;
alter table public.coach_teams drop constraint if exists coach_teams_group_labels_object;
alter table public.coach_teams add constraint coach_teams_group_labels_object check (jsonb_typeof(group_labels) = 'object');

create or replace function public.set_my_team_group_label(p_group text, p_label text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare me public.profiles; team uuid; clean text; labels jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role::text not in ('coach', 'admin') then raise exception 'Coach sign-in required.' using errcode = '42501'; end if;
  if not private.jkcrew_actor_approved(me.id) then raise exception 'Approved coach access required.' using errcode = '42501'; end if;
  select m.team_id into team from private.coach_team_memberships m where m.coach_id = me.id and m.status = 'active';
  if team is null then raise exception 'Join a team first.' using errcode = '42501'; end if;
  if p_group not in ('monday', 'tuesday', 'wednesday', 'online', 'elite', 'injured') then raise exception 'Choose a training group.' using errcode = '22023'; end if;
  clean := nullif(regexp_replace(btrim(coalesce(p_label, '')), '\s+', ' ', 'g'), '');
  if clean is not null and char_length(clean) > 30 then raise exception 'Keep group names to 30 characters.' using errcode = '22023'; end if;
  if clean ~ '[<>"`&]' then raise exception 'Group names can use letters, numbers and simple punctuation only.' using errcode = '22023'; end if;
  update public.coach_teams t
     set group_labels = case when clean is null then t.group_labels - p_group else t.group_labels || jsonb_build_object(p_group, clean) end,
         updated_at = now()
   where t.id = team
  returning t.group_labels into labels;
  return labels;
end $$;
revoke all on function public.set_my_team_group_label(text, text) from public, anon;
grant execute on function public.set_my_team_group_label(text, text) to authenticated;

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
    'group_labels', coalesce(team.group_labels, '{}'::jsonb)
  );
end $$;
revoke all on function public.get_my_team_settings() from public, anon;
grant execute on function public.get_my_team_settings() to authenticated;
