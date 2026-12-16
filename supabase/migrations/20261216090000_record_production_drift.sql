-- Record database objects that exist in production but were created outside
-- the migration history (found while building the GB Squad copy in London,
-- 16 December 2026). Everything here is idempotent: on production and on the
-- London copy it changes nothing; on a new copy it creates what is missing.
--
-- Note for a fresh copy: some earlier migrations already reference these
-- columns, so a straight replay of supabase/migrations stops before reaching
-- this file. Add the profile, run plan, challenge and battle columns below
-- right after the migration that creates each table, then replay the rest.

-- Columns ---------------------------------------------------------------
alter table public.profiles add column if not exists spin_direction text not null default '';
alter table public.profiles add column if not exists favourite_trick text not null default '';
alter table public.profiles add column if not exists rider_extra_tricks jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists daily_trick_order jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists tricktionary_meta jsonb not null default '{}'::jsonb;
alter table public.run_plans add column if not exists archived_at timestamptz;
alter table public.weekly_challenges add column if not exists completion_rule text not null default 'standard';
alter table public.weekly_rider_battles add column if not exists archived_at timestamptz;
alter table public.weekly_rider_battles add column if not exists archived_by uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_spin_direction_check' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_spin_direction_check
      check (spin_direction = any (array['', 'left', 'right', 'both', 'not_sure']));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'weekly_challenges_completion_rule_check' and conrelid = 'public.weekly_challenges'::regclass) then
    alter table public.weekly_challenges add constraint weekly_challenges_completion_rule_check
      check (completion_rule = any (array['standard', 'percentage_perfect']));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'weekly_rider_battles_archived_by_fkey' and conrelid = 'public.weekly_rider_battles'::regclass) then
    alter table public.weekly_rider_battles add constraint weekly_rider_battles_archived_by_fkey
      foreign key (archived_by) references public.profiles(id) on delete set null;
  end if;
end $$;

-- One active event per team, title and day ----------------------------------
create unique index if not exists dashboard_items_active_event_identity_idx
  on public.dashboard_items (team_id, lower(btrim(title)), coalesce(((due_at at time zone 'UTC'))::date, '9999-12-31'::date))
  where item_type = 'event' and completed = false;

-- Event attendance ----------------------------------------------------------
create table if not exists public.event_attendees (
  event_id uuid not null references public.dashboard_items(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint event_attendees_pkey primary key (event_id, athlete_id)
);
create index if not exists event_attendees_athlete_created_idx on public.event_attendees (athlete_id, created_at desc);
alter table public.event_attendees enable row level security;

revoke all on public.event_attendees from anon, authenticated;
grant select, insert, delete on public.event_attendees to authenticated;
grant all on public.event_attendees to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_attendees' and policyname = 'Crew can view active event attendance') then
    create policy "Crew can view active event attendance" on public.event_attendees
      for select to authenticated
      using (exists (select 1 from public.dashboard_items event
        where event.id = event_attendees.event_id and event.item_type = 'event' and event.completed = false
          and coalesce(event.end_at, event.due_at + interval '1 day', 'infinity'::timestamptz) >= now()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_attendees' and policyname = 'Riders can join active events') then
    create policy "Riders can join active events" on public.event_attendees
      for insert to authenticated
      with check (athlete_id = (select auth.uid()) and exists (select 1 from public.dashboard_items event
        where event.id = event_attendees.event_id and event.item_type = 'event' and event.completed = false
          and coalesce(event.end_at, event.due_at + interval '1 day', 'infinity'::timestamptz) >= now()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_attendees' and policyname = 'Riders can leave events') then
    create policy "Riders can leave events" on public.event_attendees
      for delete to authenticated
      using (athlete_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_attendees' and policyname = 'coach_account_approval_guard') then
    create policy coach_account_approval_guard on public.event_attendees
      as restrictive for all to authenticated
      using ((select private.coach_access_approved()))
      with check ((select private.coach_access_approved()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_attendees' and policyname = 'team_privacy_guard') then
    create policy team_privacy_guard on public.event_attendees
      as restrictive for all to authenticated
      using (private.jkcrew_team_event_visible(event_id) and private.jkcrew_same_team_profile(athlete_id))
      with check (private.jkcrew_team_event_visible(event_id) and private.jkcrew_same_team_profile(athlete_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_attendees' and policyname = 'team_related_records_guard') then
    create policy team_related_records_guard on public.event_attendees
      as restrictive for all to authenticated
      using (event_id is null or private.jkcrew_resource_visible('dashboard_items', event_id))
      with check (event_id is null or private.jkcrew_resource_visible('dashboard_items', event_id));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'assert_team_foreign_keys' and tgrelid = 'public.event_attendees'::regclass) then
    create trigger assert_team_foreign_keys before insert or update on public.event_attendees
      for each row execute function private.assert_team_foreign_keys();
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'event_attendees') then
    alter publication supabase_realtime add table public.event_attendees;
  end if;
end $$;

-- Weekly challenge activation job -------------------------------------------
-- Created only when missing, so an existing job (including a paused one on a
-- client copy) is never changed or switched on by this migration.
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'jkcrew-activate-weekly-challenges') then
    perform cron.schedule('jkcrew-activate-weekly-challenges', '*/5 * * * *', 'select private.activate_due_weekly_challenges();');
  end if;
end $$;
