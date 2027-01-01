-- On the test copy (staging) only so far. Not applied to JKCREW or Team GB.
-- Face ID / Touch ID (passkey) login for coaches.
-- Supabase marks a passkey sign-in as aal1 with amr "passkey", so the lock is ours:
-- once a coach turns it on, only a passkey session opens team data.
-- A password session can't add, remove or switch off a passkey on a locked account.
create table if not exists private.coach_passkey_locks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  turned_on_at timestamptz not null default now(),
  add_until timestamptz
);
alter table private.coach_passkey_locks enable row level security;
revoke all on private.coach_passkey_locks from public, anon, authenticated;

create or replace function private.session_used_passkey()
returns boolean language sql stable set search_path to ''
as $function$
  select case when jsonb_typeof(auth.jwt()->'amr')='array' then exists(
    select 1 from jsonb_array_elements(auth.jwt()->'amr') e where e->>'method'='passkey' or e='"passkey"'::jsonb
  ) else false end;
$function$;
revoke all on function private.session_used_passkey() from public, anon;
grant execute on function private.session_used_passkey() to authenticated, service_role;

create or replace function private.coach_session_verified()
returns boolean language sql stable security definer set search_path to ''
as $function$
  select case
    when exists(select 1 from private.coach_passkey_locks l where l.user_id=auth.uid()) then private.session_used_passkey()
    else coalesce(auth.jwt()->>'aal','')='aal2'
      or not exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status::text='verified')
  end;
$function$;

create or replace function private.guard_coach_passkeys()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid := case when tg_op='DELETE' then old.user_id else new.user_id end;
begin
  if tg_op='INSERT' then
    -- One add per permission.
    update private.coach_passkey_locks set add_until=null where user_id=v_user and add_until>now();
    if found then return new; end if;
  end if;
  if exists(select 1 from private.coach_passkey_locks where user_id=v_user)
    and exists(select 1 from auth.users where id=v_user) then
    raise exception 'Use Face ID first to change how this account signs in.' using errcode='42501';
  end if;
  return case when tg_op='DELETE' then old else new end;
end;
$function$;
revoke all on function private.guard_coach_passkeys() from public, anon, authenticated;
drop trigger if exists guard_coach_passkeys on auth.webauthn_credentials;
create trigger guard_coach_passkeys before insert or delete on auth.webauthn_credentials
  for each row execute function private.guard_coach_passkeys();

create or replace function public.coach_passkey_login(p_action text default 'status')
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid := auth.uid(); v_passkey boolean := private.session_used_passkey();
begin
  if v_user is null or not exists(select 1 from public.profiles p where p.id=v_user and p.role::text in ('coach','admin')) then
    raise exception 'Coach account needed.' using errcode='42501';
  end if;
  if p_action<>'status' then
    -- Turning it on needs a working Face ID sign-in, so nobody can lock themselves out.
    if not v_passkey or not private.coach_session_verified() then raise exception 'Use Face ID first.' using errcode='42501'; end if;
    if p_action='on' then
      if not exists(select 1 from auth.webauthn_credentials c where c.user_id=v_user) then raise exception 'Use Face ID first.' using errcode='42501'; end if;
      insert into private.coach_passkey_locks(user_id) values(v_user) on conflict do nothing;
    elsif p_action='off' then delete from private.coach_passkey_locks where user_id=v_user;
    elsif p_action='add' then update private.coach_passkey_locks set add_until=now()+interval '5 minutes' where user_id=v_user;
    else raise exception 'Unknown action.' using errcode='22023'; end if;
  end if;
  return jsonb_build_object('on', exists(select 1 from private.coach_passkey_locks where user_id=v_user), 'used', v_passkey);
end;
$function$;
revoke all on function public.coach_passkey_login(text) from public, anon;
grant execute on function public.coach_passkey_login(text) to authenticated;
