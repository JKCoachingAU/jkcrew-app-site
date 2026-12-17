-- Younger riders (Junior / Development level, or under 13) get the simple version of the goals set-up.
create or replace function private.year_goals_simple(p_athlete_id uuid)
returns boolean language sql stable set search_path to '' as $$
  select exists (select 1 from public.profiles p where p.id = p_athlete_id and p.age is not null and p.age < 13)
    or exists (select 1 from public.coach_athletes ca where ca.athlete_id = p_athlete_id and lower(coalesce(ca.rider_level, '')) in ('junior', 'development', 'emerging'));
$$;
create or replace function public.get_my_year_goals(p_year integer default 2027)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles me where me.id = auth.uid() and me.role::text = 'athlete') then
    raise exception 'Goals are private to the rider and their coach.' using errcode = '42501';
  end if;
  return private.year_goals_payload(auth.uid(), p_year, false) || jsonb_build_object('simple', private.year_goals_simple(auth.uid()));
end $$;
revoke all on function private.year_goals_simple(uuid) from public, anon, authenticated;
