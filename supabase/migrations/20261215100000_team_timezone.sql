-- Team GB readiness:
--  * each purchasing team runs on its own clock (null = Australia/Brisbane, unchanged);
--    new head-coach teams take their country's clock automatically
--  * riders and parents joining a team take the team's country when they have none
--  * the caller's team clock and head-coach name are available to the app
--  * server notifications name the rider's own coach instead of "Coach JK"
--  * the platform owner is notified when a coach applies

alter table public.coach_teams add column if not exists timezone text;
alter table public.coach_teams drop constraint if exists coach_teams_timezone_format;
alter table public.coach_teams add constraint coach_teams_timezone_format
  check (timezone is null or timezone ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+){1,2}$');

create or replace function private.validate_coach_team_timezone()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.timezone is not null and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'Choose a valid time zone.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists validate_coach_team_timezone on public.coach_teams;
create trigger validate_coach_team_timezone before insert or update of timezone on public.coach_teams
  for each row execute function private.validate_coach_team_timezone();

grant select (timezone), update (timezone) on public.coach_teams to authenticated;

-- "COACH JK" -> "Coach JK"; mixed-case names are kept as typed.
create or replace function private.jkcrew_coach_label(p_coach uuid)
returns text language sql stable security definer set search_path to '' as $$
  select case
    when p.id is null or btrim(coalesce(p.display_name, '')) = '' then 'Your coach'
    when p.display_name <> upper(p.display_name) then btrim(p.display_name)
    else (select string_agg(case when char_length(w) <= 3 then w else initcap(w) end, ' ' order by ord)
            from regexp_split_to_table(btrim(p.display_name), '\s+') with ordinality as t(w, ord))
  end
  from (select 1) one left join public.profiles p on p.id = p_coach;
$$;
revoke all on function private.jkcrew_coach_label(uuid) from public, anon, authenticated;

create or replace function public.get_my_team_settings()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare team public.coach_teams; head uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required.' using errcode = '42501'; end if;
  select * into team from public.coach_teams where id = private.jkcrew_profile_team_id(auth.uid());
  select m.coach_id into head from private.coach_team_memberships m
   where m.team_id = team.id and m.status = 'active' and m.role = 'head_coach'
   order by m.joined_at limit 1;
  return jsonb_build_object(
    'team_id', team.id,
    'timezone', coalesce(team.timezone, 'Australia/Brisbane'),
    'country_code', coalesce(team.country_code, ''),
    'coach_name', case when head is null then 'Your coach' else private.jkcrew_coach_label(head) end
  );
end $$;
revoke all on function public.get_my_team_settings() from public, anon;
grant execute on function public.get_my_team_settings() to authenticated;

create or replace function private.default_profile_country_from_team(p_user uuid, p_team uuid)
returns void language sql security definer set search_path to '' as $$
  update public.profiles p
     set country_code = t.country_code, country_name = t.country_name, updated_at = now()
    from public.coach_teams t
   where p.id = p_user and t.id = p_team
     and coalesce(p.country_code, '') = '' and coalesce(t.country_code, '') <> '';
$$;
revoke all on function private.default_profile_country_from_team(uuid, uuid) from public, anon, authenticated;

-- Patch existing functions by exact text replacement, failing loudly if the text moved.
do $patch$
declare
  target regprocedure; def text; patched text;
  edits jsonb := jsonb_build_array(
    jsonb_build_object('fn', 'public.join_team_registration(text)',
      'old', 'return jsonb_build_object(''status'',''registered'',''role'',actual_role,''team_id'',invitation.team_id);',
      'new', 'perform private.default_profile_country_from_team(auth.uid(), invitation.team_id); return jsonb_build_object(''status'',''registered'',''role'',actual_role,''team_id'',invitation.team_id);'),
    jsonb_build_object('fn', 'public.initialize_registered_team_member(uuid,text,text)',
      'old', 'return jsonb_build_object(''status'',''registered'',''role'',p_role,''team_id'',invitation.team_id);',
      'new', 'perform private.default_profile_country_from_team(p_user_id, invitation.team_id); return jsonb_build_object(''status'',''registered'',''role'',p_role,''team_id'',invitation.team_id);'),
    jsonb_build_object('fn', 'public.initialize_registered_coach(uuid,text,text,text)',
      'old', 'country_name=p.country_name from public.profiles p',
      'new', 'country_name=p.country_name,timezone=coalesce(t.timezone,private.approved_4793769d58552b55054bc6c5(p.country_code)) from public.profiles p'),
    jsonb_build_object('fn', 'private.notify_list_request_declined()',
      'old', '''Coach JK declined this list request. Open it to make changes.''',
      'new', 'private.jkcrew_coach_label(new.coach_id) || '' declined this list request. Open it to make changes.'''),
    jsonb_build_object('fn', 'private.notify_sheet_scheduled()',
      'old', '''Coach JK scheduled your training sheet',
      'new', 'private.jkcrew_coach_label(new.coach_id) || '' scheduled your training sheet'),
    jsonb_build_object('fn', 'private.create_three_sided_rider_battle(uuid[],uuid[],uuid[],integer,integer)',
      'old', 'coalesce(creator.display_name, ''Coach JK'')',
      'new', 'private.jkcrew_coach_label(creator.id)'),
    jsonb_build_object('fn', 'private.jkcrew_notification_allowed(uuid,text,jsonb)',
      'old', 'if p_type in (''daily_hype'',''notification_test'',''recovery_checkin_reminder'') then return true; end if;',
      'new', 'if p_type in (''daily_hype'',''notification_test'',''recovery_checkin_reminder'') then return true; end if; if p_type=''coach_application'' then return exists(select 1 from public.profiles owner where owner.id=p_recipient and owner.is_platform_owner) and exists(select 1 from private.coach_account_access access where access.coach_id=private.jkcrew_notification_uuid(v_payload->>''coach_id'')); end if;')
  );
  e jsonb;
begin
  for e in select * from jsonb_array_elements(edits) loop
    target := (e->>'fn')::regprocedure;
    def := pg_get_functiondef(target);
    if position(e->>'old' in def) = 0 then
      raise exception 'Patch target text not found in %', e->>'fn';
    end if;
    patched := replace(def, e->>'old', e->>'new');
    execute patched;
  end loop;
end
$patch$;

-- Tell the platform owner when a coach applies.
create or replace function private.notify_coach_application()
returns trigger language plpgsql security definer set search_path to '' as $$
declare owner record; applicant public.profiles; team_name text;
begin
  if new.status <> 'pending' or (tg_op = 'UPDATE' and old.status = 'pending') then return new; end if;
  select * into applicant from public.profiles where id = new.coach_id;
  select t.name into team_name from public.coach_teams t where t.id = private.jkcrew_profile_team_id(new.coach_id);
  for owner in select id from public.profiles where is_platform_owner and id <> new.coach_id loop
    begin
    perform private.emit_jkcrew_notification(
      owner.id, 'coach_application', 'New coach waiting for approval',
      coalesce(nullif(btrim(applicant.display_name), ''), 'A coach') || coalesce(' (' || nullif(btrim(team_name), '') || ')', '') || ' has applied for coach access.',
      'teams', jsonb_build_object('coach_id', new.coach_id),
      'coach-application:' || new.coach_id::text || ':' || to_char(coalesce(new.created_at, now()), 'YYYYMMDDHH24MISS'), null
    );
    exception when others then
      -- An alert must never block a coach from registering.
      raise warning 'Coach application alert skipped: %', sqlerrm;
    end;
  end loop;
  return new;
end $$;
revoke all on function private.notify_coach_application() from public, anon, authenticated;
drop trigger if exists notify_coach_application on private.coach_account_access;
create trigger notify_coach_application after insert or update of status on private.coach_account_access
  for each row execute function private.notify_coach_application();
