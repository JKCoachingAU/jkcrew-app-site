-- Coach-chosen rider level (e.g. Elite, Advanced, Junior, Development) shown in the Riders tab.
-- Each coach team keeps its own list of level names, so a team can use labels such as
-- Emerging / Podium Potential / Podium Ready instead.

alter table public.coach_teams
  add column if not exists rider_levels text[] not null default array['Elite','Advanced','Junior','Development']::text[];

alter table public.coach_teams
  add constraint coach_teams_rider_levels_valid check (
    coalesce(array_length(rider_levels, 1), 0) between 1 and 8
    and array_position(rider_levels, null) is null
  );

alter table public.coach_athletes
  add column if not exists rider_level text;

alter table public.coach_athletes
  add constraint coach_athletes_rider_level_length check (rider_level is null or char_length(rider_level) between 1 and 40);

grant select (rider_levels), insert (rider_levels), update (rider_levels) on public.coach_teams to authenticated;
grant select (rider_level), update (rider_level) on public.coach_athletes to authenticated;

-- Keep co-coaches on the same account team in step when a level changes.
create or replace function private.sync_team_roster_change()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare team uuid; source record;
begin
  if pg_trigger_depth()>1 then return coalesce(new,old); end if;
  if tg_table_name='coach_account_access' then
    if new.status='approved' then perform private.sync_approved_team_roster(private.jkcrew_profile_team_id(new.coach_id)); end if;
    return new;
  end if;
  team:=private.jkcrew_profile_team_id(coalesce(new.coach_id,old.coach_id));
  if tg_table_name='coach_athletes' then
    if tg_op='DELETE' then
      delete from public.coach_athlete_groups g using private.coach_team_memberships m
        where g.coach_id=m.coach_id and m.team_id=team and g.athlete_id=old.athlete_id;
      delete from public.coach_athletes c using private.coach_team_memberships m
        where c.coach_id=m.coach_id and m.team_id=team and c.athlete_id=old.athlete_id;
      return old;
    end if;
    update public.coach_athletes c set team_id=new.team_id,group_name=new.group_name,rider_level=new.rider_level
      from private.coach_team_memberships m where c.coach_id=m.coach_id and m.team_id=team
      and c.athlete_id=new.athlete_id and c.coach_id<>new.coach_id;
    perform private.sync_approved_team_roster(team);
  else
    if tg_op='DELETE' or (tg_op='UPDATE' and (old.group_name,old.athlete_id) is distinct from (new.group_name,new.athlete_id)) then
      delete from public.coach_athlete_groups g using private.coach_team_memberships m
        where g.coach_id=m.coach_id and m.team_id=team and g.athlete_id=old.athlete_id and g.group_name=old.group_name;
    end if;
    if tg_op<>'DELETE' then
      insert into public.coach_athlete_groups(coach_id,athlete_id,group_name,membership_type,expires_at,notes)
      select m.coach_id,new.athlete_id,new.group_name,new.membership_type,new.expires_at,new.notes
      from private.coach_team_memberships m where m.team_id=team and m.status='active' and private.jkcrew_actor_approved(m.coach_id)
      on conflict(coach_id,athlete_id,group_name) do update set membership_type=excluded.membership_type,expires_at=excluded.expires_at,notes=excluded.notes;
    end if;
  end if;
  return coalesce(new,old);
end $function$;
