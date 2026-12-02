-- Historical Intervals.icu settings associated with activities; not Garmin test results.
create view public.trainingiq_intervals_threshold_observations with (security_invoker=true) as
with r as (
 select user_id,date,sport,coalesce(raw_payload->'intervalsIcu',raw_payload->'intervals_icu') as payload
 from public.workouts where raw_payload ? 'intervalsIcu' or raw_payload ? 'intervals_icu'
), parsed as (
 select user_id,date,sport,payload->>'id' as source_activity_id,
 case when payload->'raw'->>'lthr' ~ '^[0-9]{2,3}$' then (payload->'raw'->>'lthr')::integer end as hr,
 case when payload->'raw'->>'threshold_pace' ~ '^[0-9]{1,2}(\.[0-9]{1,12})?$' then (payload->'raw'->>'threshold_pace')::numeric end as speed_mps
 from r
)
select distinct user_id,date,sport,source_activity_id,
 case when hr between 30 and 240 then hr end as lthr_bpm,
 case when sport='running' and speed_mps between 0.5 and 12 then speed_mps end as threshold_speed_mps,
 case when sport='running' and speed_mps between 0.5 and 12 then round(1000/speed_mps) end as threshold_pace_sec_km
from parsed where source_activity_id is not null and (hr between 30 and 240 or (sport='running' and speed_mps between 0.5 and 12));
revoke all on public.trainingiq_intervals_threshold_observations from public,anon,authenticated,service_role;
grant select on public.trainingiq_intervals_threshold_observations to authenticated,service_role;
