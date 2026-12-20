-- Parent registration invites can carry a rider link. When the parent signs up
-- with the code, the parent_athletes row is created automatically (same team only).
alter table private.coach_team_invites
  add column if not exists link_athlete_id uuid references public.profiles(id) on delete set null,
  add column if not exists link_relationship text;

create or replace function public.join_team_registration(p_code text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare invitation private.coach_team_invites; actual_role text;
begin
  select role::text into actual_role from public.profiles where id=auth.uid();
  if actual_role is null or actual_role not in ('athlete','parent') then raise exception 'Rider or parent sign-in required.' using errcode='42501'; end if;
  select * into invitation from private.coach_team_invites where code_hash=sha256(convert_to(upper(btrim(p_code)),'UTF8')) for update;
  if invitation.team_id is null or invitation.role<>actual_role or invitation.consumed_at is not null or invitation.expires_at<=now()
    or not private.jkcrew_actor_approved(invitation.created_by)
    or not exists(select 1 from private.coach_team_memberships inviter where inviter.coach_id=invitation.created_by and inviter.team_id=invitation.team_id and inviter.status='active') then raise exception 'That team invitation is invalid or expired.' using errcode='42501'; end if;
  if exists(select 1 from private.jkcrew_user_team_ids(auth.uid()) t where t.team_id<>invitation.team_id) then raise exception 'This account already belongs to another private team.' using errcode='42501'; end if;
  update auth.users set raw_app_meta_data=coalesce(raw_app_meta_data,'{}')||jsonb_build_object('registered_coach_id',invitation.created_by) where id=auth.uid();
  update private.coach_team_invites set consumed_by=auth.uid(),consumed_at=now() where code_hash=invitation.code_hash;
  perform private.default_profile_country_from_team(auth.uid(), invitation.team_id);
  -- Optional rider link for parent invites. Only riders on the inviting coach's team qualify;
  -- the parent_athletes trigger re-checks team isolation. Never fail the sign-up over it.
  if actual_role='parent' and invitation.link_athlete_id is not null
     and private.jkcrew_profile_team_id(invitation.link_athlete_id)=invitation.team_id then
    begin
      insert into public.parent_athletes(parent_id, athlete_id, coach_id, relationship)
      values (auth.uid(), invitation.link_athlete_id, invitation.created_by, nullif(btrim(coalesce(invitation.link_relationship,'')),''))
      on conflict (parent_id, athlete_id) do nothing;
    exception when others then
      raise warning 'join_team_registration: parent link skipped (%)', sqlerrm;
    end;
  end if;
  return jsonb_build_object('status','registered','role',actual_role,'team_id',invitation.team_id,'linked_athlete_id',case when actual_role='parent' then invitation.link_athlete_id end);
end $function$;
