-- Run bounded additional imports only while work remains; reuse ticketed owner-only scheduler.
-- 4 daytime opportunities per day, in addition to the existing daily and app-open sync.
create function public.enqueue_garmin_fit_backfill()
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid; v_latest public.garmin_sync_jobs%rowtype;
begin
 select owner_id into strict v_owner from public.garmin_personal_owner;
 perform pg_advisory_xact_lock(52631241);
 select * into v_latest from public.garmin_sync_jobs where user_id=v_owner order by created_at desc limit 1;
 if found then
  if v_latest.status in ('queued','running') or v_latest.created_at>now()-interval '30 minutes' then return null; end if;
  if v_latest.status='failed' or coalesce(v_latest.result->'activity_audit'->>'fit_status','') in ('rate_or_auth_limit','failed') or coalesce(v_latest.result->'activity_audit'->>'status','') not in ('complete','partial') then return null; end if;
 end if;
 if not exists (
  select 1 from public.garmin_activity_summary g left join public.garmin_fit_streams s on s.user_id=g.user_id and s.activity_id=g.activity_id
  where g.user_id=v_owner and (s.activity_id is null or (s.status in ('network_error','unavailable') and s.fetched_at<now()-interval '1 day'))
 ) then return null; end if;
 return public.enqueue_garmin_sync((now() at time zone 'Europe/Amsterdam')::date-2,(now() at time zone 'Europe/Amsterdam')::date);
end$$;
revoke all on function public.enqueue_garmin_fit_backfill() from public,anon,authenticated,service_role;
-- Fixed UTC schedule stays within daytime in Amsterdam in both seasons.
select cron.schedule('garmin-fit-backfill','20 8,11,14,17 * * *','select public.enqueue_garmin_fit_backfill();');
