-- Park Finder (Shred Zone): each person's favourite parks and saved trips.
--
-- The parks themselves are public OpenStreetMap data, published weekly to the
-- `skateparks` data branch (tools/update-skateparks.mjs); none of it is stored
-- here. These tables hold only what a rider, parent or coach picks for
-- themselves. Nobody else can see them: not coaches, not parents, not other
-- riders. A saved trip never holds a precise home location: when a trip
-- starts from "my location" the app rounds it to about 1 km before saving.

create schema if not exists private;

create table if not exists public.park_favourites (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  park_key text not null check (park_key ~ '^[nwr][0-9]{1,15}$'),
  country text not null check (country in ('AU', 'DE', 'US', 'GB')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  kinds text not null check (kinds ~ '^[spb]{1,3}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, park_key)
);

create table if not exists public.park_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  country text not null check (country in ('AU', 'DE', 'US', 'GB')),
  start_label text not null check (char_length(btrim(start_label)) between 1 and 60),
  start_lat double precision not null check (start_lat between -90 and 90),
  start_lon double precision not null check (start_lon between -180 and 180),
  stops jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists park_trips_user_updated_idx on public.park_trips (user_id, updated_at desc);

-- A stop is {"k": park key, "n": name, "la": lat, "lo": lon, "t": kinds}.
-- 1 to 10 stops: a maps link can route through at most that many.
create or replace function private.park_trip_stops_valid(stops jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(stops) = 'array'
    and jsonb_array_length(stops) between 1 and 10
    and not exists (
      select 1 from jsonb_array_elements(stops) as stop
      where jsonb_typeof(stop) <> 'object'
        or (select count(*) from jsonb_object_keys(stop)) <> 5
        or coalesce(stop->>'k', '') !~ '^[nwr][0-9]{1,15}$'
        or jsonb_typeof(stop->'n') <> 'string'
        or char_length(btrim(stop->>'n')) not between 1 and 120
        or jsonb_typeof(stop->'la') <> 'number'
        or jsonb_typeof(stop->'lo') <> 'number'
        or (stop->>'la')::double precision not between -90 and 90
        or (stop->>'lo')::double precision not between -180 and 180
        or coalesce(stop->>'t', '') !~ '^[spb]{1,3}$'
    );
$$;

alter table public.park_trips drop constraint if exists park_trips_stops_valid;
alter table public.park_trips add constraint park_trips_stops_valid check (private.park_trip_stops_valid(stops));

-- Keep each person's lists a sensible size, and stamp trip edits.
create or replace function private.park_finder_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'park_favourites' then
    perform pg_advisory_xact_lock(hashtextextended('park_favourites:' || new.user_id::text, 0));
    if (select count(*) from public.park_favourites where user_id = new.user_id) >= 300 then
      raise exception 'You can keep up to 300 favourite parks' using errcode = 'P0001';
    end if;
  elsif tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('park_trips:' || new.user_id::text, 0));
    if (select count(*) from public.park_trips where user_id = new.user_id) >= 50 then
      raise exception 'You can keep up to 50 saved trips' using errcode = 'P0001';
    end if;
    new.created_at := now();
    new.updated_at := now();
  else
    new.id := old.id;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.park_finder_limits() from public, anon, authenticated;

drop trigger if exists park_favourites_limits on public.park_favourites;
create trigger park_favourites_limits before insert on public.park_favourites
  for each row execute function private.park_finder_limits();
drop trigger if exists park_trips_limits on public.park_trips;
create trigger park_trips_limits before insert or update on public.park_trips
  for each row execute function private.park_finder_limits();

alter table public.park_favourites enable row level security;
alter table public.park_trips enable row level security;

drop policy if exists "Own favourite parks: read" on public.park_favourites;
create policy "Own favourite parks: read" on public.park_favourites
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Own favourite parks: add" on public.park_favourites;
create policy "Own favourite parks: add" on public.park_favourites
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Own favourite parks: remove" on public.park_favourites;
create policy "Own favourite parks: remove" on public.park_favourites
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Own park trips: read" on public.park_trips;
create policy "Own park trips: read" on public.park_trips
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Own park trips: add" on public.park_trips;
create policy "Own park trips: add" on public.park_trips
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Own park trips: change" on public.park_trips;
create policy "Own park trips: change" on public.park_trips
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Own park trips: remove" on public.park_trips;
create policy "Own park trips: remove" on public.park_trips
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.park_favourites, public.park_trips from anon, authenticated;
grant select, insert, delete on public.park_favourites to authenticated;
grant select, insert, update, delete on public.park_trips to authenticated;
grant execute on function private.park_trip_stops_valid(jsonb) to authenticated;
