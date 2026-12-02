-- Safe aggregate metadata only: no API credentials or webhook payloads.
create or replace view public.trainingiq_source_sync_status with (security_invoker=true) as
select d.user_id,'strava'::text as source,d.sync_status::text as status,d.last_sync_at::text as last_sync,
 (select count(*) from public.workouts w where w.user_id=d.user_id and w.source='strava') as record_count,
 (select max(e.event_time)::text from public.strava_webhook_events e where e.user_id=d.user_id) as last_webhook,
 (select count(*) from public.strava_webhook_events e where e.user_id=d.user_id and e.processed_at is not null and coalesce(e.processing_error,'')='') as successful_webhooks
from public.data_sources d where d.provider='strava'
union all
select w.user_id,'intervals_icu','observed',max(coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu')->>'syncedAt'),
 count(*),null::text,null::bigint
from public.workouts w where w.raw_payload ? 'intervalsIcu' or w.raw_payload ? 'intervals_icu' group by w.user_id
union all
select g.user_id,'garmin','observed',max(g.fetched_at)::text,count(*),null::text,null::bigint
from public.garmin_activity_summary g group by g.user_id;
revoke all on public.trainingiq_source_sync_status from public,anon,authenticated,service_role;
grant select on public.trainingiq_source_sync_status to authenticated,service_role;
