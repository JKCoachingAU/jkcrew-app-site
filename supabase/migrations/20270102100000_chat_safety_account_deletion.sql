-- On the test copy (staging) only so far. Not applied to JKCREW or Team GB.
-- Chat blocking, reports that keep a copy of the message, and deleting your own account.

-- 1. Blocking -------------------------------------------------------------
create table if not exists private.crew_chat_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table private.crew_chat_blocks enable row level security;
revoke all on private.crew_chat_blocks from public, anon, authenticated;

create or replace function private.crew_chat_hidden(p_author uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists(select 1 from private.crew_chat_blocks b where b.blocker_id=auth.uid() and b.blocked_id=p_author);
$function$;
revoke all on function private.crew_chat_hidden(uuid) from public, anon;
grant execute on function private.crew_chat_hidden(uuid) to authenticated, service_role;

drop policy if exists hide_blocked_people on public.crew_posts;
create policy hide_blocked_people on public.crew_posts as restrictive for select to authenticated
  using (not private.crew_chat_hidden(author_id));
drop policy if exists hide_blocked_people on public.crew_post_reactions;
create policy hide_blocked_people on public.crew_post_reactions as restrictive for select to authenticated
  using (not private.crew_chat_hidden(user_id));

create or replace function public.get_my_chat_blocks()
returns table(id uuid, name text) language sql stable security definer set search_path to ''
as $function$
  select p.id, p.display_name from private.crew_chat_blocks b join public.profiles p on p.id=b.blocked_id
  where b.blocker_id=auth.uid() order by lower(p.display_name);
$function$;
create or replace function public.set_chat_block(p_user uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode='42501'; end if;
  if not p_blocked then delete from private.crew_chat_blocks where blocker_id=auth.uid() and blocked_id=p_user; return; end if;
  -- Coaches supervise the chat, so they can't hide riders and riders can't hide coaches.
  if p_user is null or p_user=auth.uid()
    or not exists(select 1 from public.profiles where id=auth.uid() and role::text in ('athlete','parent'))
    or not exists(select 1 from public.profiles where id=p_user and role::text='athlete')
    or not private.jkcrew_same_team_profile(p_user) then
    raise exception 'That person can''t be blocked.' using errcode='42501';
  end if;
  insert into private.crew_chat_blocks(blocker_id,blocked_id) values(auth.uid(),p_user) on conflict do nothing;
end $function$;

-- Same two places that send chat without going through the table rules.
do $patch$
declare def text; next_def text; fn regprocedure;
begin
  fn := 'private.queue_jkcrew_chat_push()'::regprocedure; def := pg_get_functiondef(fn);
  if position('crew_chat_blocks' in def)=0 then
    next_def := replace(def, 'where recipient.id <> new.author_id', 'where recipient.id <> new.author_id
    and not exists (select 1 from private.crew_chat_blocks block where block.blocker_id = recipient.id and block.blocked_id = new.author_id)');
    if next_def=def then raise exception 'chat push not patched'; end if; execute next_def;
  end if;
  select p.oid::regprocedure into fn from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.prosrc ~ 'from public.crew_posts cp join public.profiles p on p.id=cp.author_id' and p.proname like 'approved_%';
  def := pg_get_functiondef(fn);
  if position('crew_chat_hidden' in def)=0 then
    next_def := replace(def, 'where private.jkcrew_same_team_profile(cp.author_id)', 'where not private.crew_chat_hidden(cp.author_id) and private.jkcrew_same_team_profile(cp.author_id)');
    if next_def=def then raise exception 'chat feed not patched'; end if; execute next_def;
  end if;
  -- New notification types.
  fn := 'private.jkcrew_notification_allowed(uuid,text,jsonb)'::regprocedure; def := pg_get_functiondef(fn);
  if position('chat_report' in def)=0 then
    next_def := replace(def, 'if p_type=''park_king_changed'' then', 'if p_type=''chat_report'' then
    return exists(select 1 from private.crew_chat_reports report join public.profiles coach on coach.id=p_recipient
      where report.id=private.jkcrew_notification_uuid(v_payload->>''report_id'') and coach.role::text in (''coach'',''admin'')
        and private.jkcrew_profiles_share_team(p_recipient,report.reporter_id));
  elsif p_type=''member_deleted'' then
    return exists(select 1 from public.profiles coach where coach.id=p_recipient and coach.role::text in (''coach'',''admin''));
  elsif p_type=''coach_deletion_request'' then
    return exists(select 1 from public.profiles owner where owner.id=p_recipient and owner.is_platform_owner);
  elsif p_type=''park_king_changed'' then');
    if next_def=def then raise exception 'notification rule not patched'; end if; execute next_def;
  end if;
end $patch$;

-- 2. Reports --------------------------------------------------------------
-- Keeps a copy, so deleting the message doesn't delete the evidence.
create table if not exists private.crew_chat_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('mean','rude','unsafe','private','other')),
  body text not null default '',
  has_clip boolean not null default false,
  status text not null default 'open' check (status in ('open','reviewed')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  unique (post_id, reporter_id)
);
alter table private.crew_chat_reports enable row level security;
revoke all on private.crew_chat_reports from public, anon, authenticated;
create index if not exists crew_chat_reports_open on private.crew_chat_reports(created_at desc) where status='open';
insert into private.crew_chat_reports(post_id,author_id,reporter_id,reason,body,has_clip,created_at)
  select r.post_id,p.author_id,r.reporter_id,'other',coalesce(p.body,''),coalesce(p.metadata->>'media_path','')<>'',r.created_at
  from public.crew_post_reports r join public.crew_posts p on p.id=r.post_id where r.status='open' and p.author_id is not null
  on conflict do nothing;

create or replace function public.report_chat_post(p_post uuid, p_reason text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_post public.crew_posts; v_report uuid;
begin
  select * into v_post from public.crew_posts where id=p_post and post_type in ('chat','announcement');
  if auth.uid() is null or v_post.id is null or v_post.author_id=auth.uid()
    -- Coaches read the reports, so a worry about a coach goes to a parent or JKC instead.
    or not exists(select 1 from public.profiles where id=v_post.author_id and role::text='athlete')
    or not private.jkcrew_same_team_profile(v_post.author_id) or not private.jkcrew_crew_post_allowed(v_post.metadata) then
    raise exception 'That message can''t be reported.' using errcode='42501';
  end if;
  insert into private.crew_chat_reports(post_id,author_id,reporter_id,reason,body,has_clip)
    values(v_post.id,v_post.author_id,auth.uid(),p_reason,coalesce(v_post.body,''),coalesce(v_post.metadata->>'media_path','')<>'')
    on conflict (post_id,reporter_id) do nothing returning id into v_report;
  if v_report is null then return; end if;
  -- One alert per message, however many people report it.
  insert into public.push_notification_queue(recipient_id,notification_type,title,body,url,payload,dedupe_key)
    select m.coach_id,'chat_report','A chat message was reported','Open the crew board to check it.','./?push=board',
      jsonb_build_object('view','board','report_id',v_report),'chat-report:'||v_post.id||':'||m.coach_id
    from (select distinct t.coach_id from private.coach_team_memberships t
      where t.status='active' and t.team_id in (select team_id from private.jkcrew_user_team_ids(auth.uid()))) m
    where m.coach_id not in (v_post.author_id,auth.uid())
    on conflict (dedupe_key) do nothing;
end $function$;

create or replace function public.get_chat_reports()
returns table(id uuid, post_id uuid, author_name text, reporter_name text, reason text, body text, has_clip boolean, still_there boolean, created_at timestamptz)
language sql stable security definer set search_path to ''
as $function$
  select r.id,r.post_id,a.display_name,w.display_name,r.reason,r.body,r.has_clip,
    exists(select 1 from public.crew_posts p where p.id=r.post_id),r.created_at
  from private.crew_chat_reports r join public.profiles a on a.id=r.author_id join public.profiles w on w.id=r.reporter_id
  where r.status='open' and r.author_id<>auth.uid() and exists(select 1 from public.profiles me where me.id=auth.uid() and me.role::text in ('coach','admin'))
    and private.jkcrew_same_team_profile(r.reporter_id)
  order by r.created_at desc limit 50;
$function$;
create or replace function public.review_chat_report(p_report uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update private.crew_chat_reports r set status='reviewed',reviewed_by=auth.uid(),reviewed_at=now()
  where r.id=p_report and exists(select 1 from public.profiles me where me.id=auth.uid() and me.role::text in ('coach','admin'))
    and private.jkcrew_same_team_profile(r.reporter_id);
  if not found then raise exception 'That report isn''t yours to review.' using errcode='42501'; end if;
end $function$;

-- 3. Deleting accounts ----------------------------------------------------
-- UCI records stopped a linked rider's account from being deleted at all.
create or replace function private.clear_deletion_blockers()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if old.role::text in ('athlete','parent') then delete from private.uci_rider_records where rider_id=old.id; end if;
  return old;
end $function$;
revoke all on function private.clear_deletion_blockers() from public, anon, authenticated;
drop trigger if exists clear_deletion_blockers on public.profiles;
create trigger clear_deletion_blockers before delete on public.profiles for each row execute function private.clear_deletion_blockers();

-- Called only by the delete-jkcrew-user function, after it has checked the password.
create or replace function public.announce_member_deleted(p_user uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_name text; v_role text;
begin
  select display_name,role::text into v_name,v_role from public.profiles where id=p_user and role::text in ('athlete','parent');
  if v_name is null then return; end if;
  insert into public.push_notification_queue(recipient_id,notification_type,title,body,url,payload,dedupe_key)
    select distinct m.coach_id,'member_deleted',v_name||' deleted their account',
      case when v_role='parent' then 'Their parent login is gone. Linked riders are not affected.' else 'Their login, videos and training history are gone.' end,
      './?push=command',jsonb_build_object('view','command'),'member-deleted:'||p_user||':'||m.coach_id
    from private.coach_team_memberships m where m.status='active' and m.team_id in (select team_id from private.jkcrew_user_team_ids(p_user))
    on conflict (dedupe_key) do nothing;
end $function$;

create table if not exists private.account_deletion_requests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  requested_at timestamptz not null default now()
);
alter table private.account_deletion_requests enable row level security;
revoke all on private.account_deletion_requests from public, anon, authenticated;
-- A coach's account holds a whole team, so it is a request the platform owner finishes.
create or replace function public.my_account_deletion_request(p_action text default 'status')
returns timestamptz language plpgsql security definer set search_path to ''
as $function$
declare v_when timestamptz; v_name text;
begin
  select display_name into v_name from public.profiles where id=auth.uid() and role::text in ('coach','admin') and not is_platform_owner;
  if v_name is null or not private.coach_session_verified() then raise exception 'Not available for this account.' using errcode='42501'; end if;
  if p_action='request' then
    insert into private.account_deletion_requests(user_id) values(auth.uid()) on conflict do nothing;
    insert into public.push_notification_queue(recipient_id,notification_type,title,body,url,payload,dedupe_key)
      select o.id,'coach_deletion_request',v_name||' asked to delete their coach account','Finish this within 30 days.','./?push=teams',
        jsonb_build_object('view','teams'),'coach-deletion:'||auth.uid()||':'||current_date
      from public.profiles o where o.is_platform_owner on conflict (dedupe_key) do nothing;
  elsif p_action='cancel' then delete from private.account_deletion_requests where user_id=auth.uid();
  elsif p_action<>'status' then raise exception 'Unknown action.' using errcode='22023'; end if;
  select requested_at into v_when from private.account_deletion_requests where user_id=auth.uid();
  return v_when;
end $function$;

revoke all on function public.get_my_chat_blocks(), public.set_chat_block(uuid,boolean), public.report_chat_post(uuid,text),
  public.get_chat_reports(), public.review_chat_report(uuid), public.announce_member_deleted(uuid), public.my_account_deletion_request(text) from public, anon, authenticated;
grant execute on function public.get_my_chat_blocks(), public.set_chat_block(uuid,boolean), public.report_chat_post(uuid,text),
  public.get_chat_reports(), public.review_chat_report(uuid), public.my_account_deletion_request(text) to authenticated;
grant execute on function public.announce_member_deleted(uuid) to service_role;
