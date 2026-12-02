-- Owner-only app-open sync, using the existing ticketed scheduler.
create schema if not exists trainingiq_private;
revoke all on schema trainingiq_private from public, anon, authenticated;
grant usage on schema trainingiq_private to authenticated;

create function trainingiq_private.garmin_app_sync(p_start boolean)
returns text language plpgsql security definer set search_path=pg_catalog
as $$
declare v_owner uuid := auth.uid(); v_job public.garmin_sync_jobs%rowtype; v_id uuid;
begin
 if v_owner is null or not exists(select 1 from public.garmin_personal_owner where owner_id=v_owner) then
  return 'not_connected';
 end if;
 if p_start is true then perform pg_advisory_xact_lock(52631241); end if;
 select * into v_job from public.garmin_sync_jobs
 where user_id=v_owner order by created_at desc limit 1;
 if found then
  if v_job.status in ('queued','running') and v_job.expires_at>now() then return v_job.status; end if;
  if p_start is not true then
   return case when v_job.status in ('queued','running') then 'failed' else v_job.status end;
  end if;
  if v_job.created_at>now()-interval '15 minutes' then
   return case when v_job.status in ('queued','running') then 'failed' else v_job.status end;
  end if;
 elsif p_start is not true then return 'not_started';
 end if;
 v_id:=public.enqueue_garmin_sync((now() at time zone 'Europe/Amsterdam')::date-2,(now() at time zone 'Europe/Amsterdam')::date);
 return case when v_id is null then 'running' else 'queued' end;
end$$;
revoke all on function trainingiq_private.garmin_app_sync(boolean) from public,anon,authenticated,service_role;
grant execute on function trainingiq_private.garmin_app_sync(boolean) to authenticated;

create function public.garmin_app_sync(p_start boolean)
returns text language sql security invoker set search_path=pg_catalog
as $$ select trainingiq_private.garmin_app_sync(p_start) $$;
revoke all on function public.garmin_app_sync(boolean) from public,anon,authenticated,service_role;
grant execute on function public.garmin_app_sync(boolean) to authenticated;
