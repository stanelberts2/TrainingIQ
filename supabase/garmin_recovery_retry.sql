-- Retry only transient network failures, at most twice in the daily window.
-- No retry for rejected credentials, rate limiting, or successful/partial imports.
create or replace function trainingiq_private.retry_garmin_daily()
returns uuid language plpgsql security invoker set search_path=pg_catalog
as $$
declare v_job public.garmin_sync_jobs%rowtype;
        v_today date := (now() at time zone 'Europe/Amsterdam')::date;
begin
 if extract(hour from now() at time zone 'Europe/Amsterdam')<>7 then return null; end if;
 perform pg_advisory_xact_lock(52631241);
 select * into v_job from public.garmin_sync_jobs
 where user_id=(select owner_id from public.garmin_personal_owner)
 order by created_at desc limit 1;
 if not found or v_job.status<>'failed' or coalesce(v_job.result->>'status','')<>'network_error'
 or (v_job.created_at at time zone 'Europe/Amsterdam')::date<>v_today
 or v_job.created_at>now()-interval '10 minutes' then return null; end if;
 return public.enqueue_garmin_sync(v_today-2,v_today);
end$$;
revoke all on function trainingiq_private.retry_garmin_daily() from public,anon,authenticated,service_role;
select cron.schedule('garmin-recovery-network-retry','15,30 5,6 * * *','select trainingiq_private.retry_garmin_daily();');
