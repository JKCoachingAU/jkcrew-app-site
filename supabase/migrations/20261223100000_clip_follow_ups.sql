-- Clip follow-ups: a rider can send the next attempt as a follow-up to an earlier clip,
-- so one trick reads as a thread.

alter table public.trick_help_requests
  add column if not exists follow_up_of uuid;
-- Deliberately not a foreign key: the generic team guard (private.assert_team_foreign_keys) inspects every
-- foreign key and does not know clips as a resource. private.check_trick_help_follow_up validates the link.
alter table public.trick_help_requests drop constraint if exists trick_help_requests_follow_up_of_fkey;
create index if not exists trick_help_requests_follow_up_of_idx on public.trick_help_requests(follow_up_of) where follow_up_of is not null;

-- A follow-up may only point at an earlier clip from the same rider. It is fixed once set.
create or replace function private.check_trick_help_follow_up()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare parent_athlete uuid;
begin
  if tg_op = 'UPDATE' and new.follow_up_of is distinct from old.follow_up_of and new.follow_up_of is not null then
    raise exception 'A clip''s follow-up link cannot be changed.' using errcode = '42501';
  end if;
  if new.follow_up_of is null or (tg_op = 'UPDATE' and new.follow_up_of is not distinct from old.follow_up_of) then return new; end if;
  if new.follow_up_of = new.id then raise exception 'A clip cannot follow itself.' using errcode = '22023'; end if;
  select athlete_id into parent_athlete from public.trick_help_requests where id = new.follow_up_of;
  if parent_athlete is null or parent_athlete is distinct from new.athlete_id then
    raise exception 'A follow-up must continue one of the rider''s own clips.' using errcode = '42501';
  end if;
  return new;
end $function$;
revoke all on function private.check_trick_help_follow_up() from public, anon, authenticated;

drop trigger if exists check_trick_help_follow_up on public.trick_help_requests;
create trigger check_trick_help_follow_up before insert or update of follow_up_of on public.trick_help_requests
  for each row execute function private.check_trick_help_follow_up();
