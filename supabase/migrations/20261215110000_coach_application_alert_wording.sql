-- Clearer owner alert for a new coach application.
create or replace function private.notify_coach_application()
returns trigger language plpgsql security definer set search_path to '' as $$
declare owner record; applicant public.profiles;
begin
  if new.status <> 'pending' or (tg_op = 'UPDATE' and old.status = 'pending') then return new; end if;
  select * into applicant from public.profiles where id = new.coach_id;
  for owner in select id from public.profiles where is_platform_owner and id <> new.coach_id loop
    begin
    perform private.emit_jkcrew_notification(
      owner.id, 'coach_application', 'New coach waiting for approval',
      coalesce(nullif(btrim(applicant.display_name), ''), 'A coach') || coalesce(' from ' || nullif(btrim(applicant.country_name), ''), '') || ' has applied for coach access. Open Teams to approve.',
      'teams', jsonb_build_object('coach_id', new.coach_id),
      'coach-application:' || new.coach_id::text || ':' || to_char(coalesce(new.created_at, now()), 'YYYYMMDDHH24MISS'), null
    );
    exception when others then
      raise warning 'Coach application alert skipped: %', sqlerrm;
    end;
  end loop;
  return new;
end $$;
revoke all on function private.notify_coach_application() from public, anon, authenticated;
