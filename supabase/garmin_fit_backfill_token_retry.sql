-- Preserve the existing cron schedule, advisory lock, enqueue operation, and grants.
-- A confirmed token-endpoint 5xx can get one extra dispatch in the existing daytime slots.
create or replace function public.enqueue_garmin_fit_backfill()
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare
 v_owner uuid;
 v_latest public.garmin_sync_jobs%rowtype;
 v_today date := (now() at time zone 'Europe/Amsterdam')::date;
 v_day_start timestamptz := v_today::timestamp at time zone 'Europe/Amsterdam';
 v_day_end timestamptz := (v_today+1)::timestamp at time zone 'Europe/Amsterdam';
begin
 select owner_id into strict v_owner from public.garmin_personal_owner;
 perform pg_advisory_xact_lock(52631241);
 select * into v_latest from public.garmin_sync_jobs where user_id=v_owner order by created_at desc limit 1;
 if found then
  if v_latest.status in ('queued','running') or v_latest.created_at>now()-interval '30 minutes' then return null; end if;
  if v_latest.status='failed' then
   -- The provider records a numeric HTTP status only for explicit token rejections.
   if (v_latest.result->>'status'='token_rejected'
       and jsonb_typeof(v_latest.result->'httpStatus')='number'
       and v_latest.result->>'httpStatus' ~ '^5[0-9]{2}$'
       and v_latest.result->'sources'='[]'::jsonb
       and not (v_latest.result ? 'activity_audit')) is distinct from true
      or v_latest.created_at<v_day_start or v_latest.created_at>=v_day_end
      or v_latest.finished_at is null or v_latest.finished_at>now()-interval '30 minutes'
   then return null; end if;
   -- Retain the first failed attempt as a monotonic daily guard. If the retry
   -- succeeds, the normal complete/partial path resumes, but a second 5xx
   -- still cannot trigger a second exceptional dispatch on the same local day.
   if (select count(*) from public.garmin_sync_jobs
       where user_id=v_owner and status='failed'
       and created_at>=v_day_start and created_at<v_day_end
       and result->>'status'='token_rejected'
       and jsonb_typeof(result->'httpStatus')='number'
       and result->>'httpStatus' ~ '^5[0-9]{2}$')<>1
   then return null; end if;
  elsif coalesce(v_latest.result->'activity_audit'->>'fit_status','') in ('rate_or_auth_limit','failed')
     or coalesce(v_latest.result->'activity_audit'->>'status','') not in ('complete','partial')
  then return null; end if;
 end if;
 if not exists (
  select 1 from public.garmin_activity_summary g left join public.garmin_fit_streams s on s.user_id=g.user_id and s.activity_id=g.activity_id
  where g.user_id=v_owner and (s.activity_id is null or (s.status in ('network_error','unavailable') and s.fetched_at<now()-interval '1 day'))
 ) then return null; end if;
 return public.enqueue_garmin_sync(v_today-2,v_today);
end$$;
