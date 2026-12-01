-- Validated against Garmin Personal API response shapes in the first genuine import.
-- Security-invoker preserves the source tables' per-user RLS.
create view public.garmin_recovery_overview with (security_invoker=true) as
with records as (
 select d.user_id,d.calendar_date,d.source,d.fetched_at,r as item
 from public.garmin_recovery_daily d cross join lateral jsonb_array_elements(d.payload) r
), metrics as (
 select user_id,calendar_date,max(fetched_at) as last_synced_at,
 max(case when source='hrv' and jsonb_typeof(item->'lastNightAvg')='number' then (item->>'lastNightAvg')::numeric end) as hrv_ms,
 max(case when source='hrv' and jsonb_typeof(item->'weeklyAvg')='number' then (item->>'weeklyAvg')::numeric end) as hrv_weekly_ms,
 max(case when source='hrv' then item->>'status' end) as hrv_status,
 max(case when source='sleep' and jsonb_typeof(item->'sleepTimeSeconds')='number' then (item->>'sleepTimeSeconds')::numeric/60 end) as sleep_minutes,
 max(case when source='sleep' and jsonb_typeof(item#>'{sleepScores,overall,value}')='number' then (item#>>'{sleepScores,overall,value}')::numeric end) as sleep_score,
 max(case when source='sleep' and jsonb_typeof(item->'deepSleepSeconds')='number' then (item->>'deepSleepSeconds')::numeric/60 end) as deep_sleep_minutes,
 max(case when source='sleep' and jsonb_typeof(item->'remSleepSeconds')='number' then (item->>'remSleepSeconds')::numeric/60 end) as rem_sleep_minutes,
 max(case when source='dailySummary' and jsonb_typeof(item#>'{heartRate,restingValue}')='number' then (item#>>'{heartRate,restingValue}')::numeric end) as resting_hr_bpm,
 max(case when source='dailySummary' and jsonb_typeof(item#>'{bodyBattery,maxValue}')='number' then (item#>>'{bodyBattery,maxValue}')::numeric end) as body_battery_max,
 max(case when source='dailySummary' and jsonb_typeof(item#>'{bodyBattery,latestValue}')='number' then (item#>>'{bodyBattery,latestValue}')::numeric end) as body_battery_latest,
 max(case when source='bodyBattery' and jsonb_typeof(item->'charged')='number' then (item->>'charged')::numeric end) as body_battery_charged,
 max(case when source='bodyBattery' and jsonb_typeof(item->'drained')='number' then (item->>'drained')::numeric end) as body_battery_drained,
 max(case when source='dailySummary' and jsonb_typeof(item#>'{stress,avgLevel}')='number' then (item#>>'{stress,avgLevel}')::numeric end) as stress_avg,
 max(case when source='vo2max' and jsonb_typeof(item#>'{generic,vo2MaxValue}')='number' then (item#>>'{generic,vo2MaxValue}')::numeric end) as garmin_vo2max_generic,
 max(case when source='vo2max' and jsonb_typeof(item#>'{cycling,vo2MaxValue}')='number' then (item#>>'{cycling,vo2MaxValue}')::numeric end) as garmin_vo2max_cycling
 from records group by user_id,calendar_date
)
select * from metrics;
revoke all on public.garmin_recovery_overview from public,anon,authenticated;
grant select on public.garmin_recovery_overview to authenticated,service_role;
-- Re-index previously fetched VO2 values without another provider request.
with records as (
 select b.user_id,b.fetched_at,part.key,part.value,part.value->>'calendarDate' as day
 from public.garmin_recovery_batches b cross join lateral jsonb_array_elements(b.payload) r
 cross join lateral jsonb_each(r) part
 where b.source='vo2max' and jsonb_typeof(b.payload)='array'
 and part.key in ('generic','cycling') and jsonb_typeof(part.value)='object'
 and part.value->>'calendarDate' between b.start_date::text and b.end_date::text
), grouped as (
 select user_id,day::date as calendar_date,jsonb_agg(jsonb_build_object(key,value)) as payload,max(fetched_at) as fetched_at
 from records where day ~ '^\d{4}-\d{2}-\d{2}$' group by user_id,day
)
insert into public.garmin_recovery_daily(user_id,source,calendar_date,payload,fetched_at)
select user_id,'vo2max',calendar_date,payload,fetched_at from grouped
on conflict(user_id,source,calendar_date) do update set payload=excluded.payload,fetched_at=excluded.fetched_at
where public.garmin_recovery_daily.fetched_at<=excluded.fetched_at;
