-- One normalized schema, multiple independent lap series. Never sum across series.
create view public.trainingiq_combined_laps with (security_invoker=true) as
with sessions as (
 select user_id,id,date,source_workout_ids,garmin_activity_id,intervals_source_workout_id
 from public.trainingiq_combined_workouts
), device as (
 select s.user_id,s.id as combined_id,s.date,'garmin_fit'::text as source_series,
 f.activity_id as source_record_id,(j->>'lap_index')::integer as lap_index,
 (j->>'start_time')::timestamptz as start_at,
 (j->>'timer_seconds')::numeric as duration_seconds,
 (j->>'elapsed_seconds')::numeric as elapsed_seconds,
 (j->>'distance_meters')::numeric as distance_meters,
 (j->>'avg_hr')::numeric as avg_hr,(j->>'max_hr')::numeric as max_hr,
 (j->>'avg_speed_mps')::numeric as avg_speed_mps,
 null::text as label,null::text as exercise_type,null::text as lap_role,null::text as effort_goal,null::text as original_pace
 from sessions s join public.garmin_fit_audit f on f.user_id=s.user_id and f.activity_id=s.garmin_activity_id and f.status='complete'
 cross join lateral jsonb_array_elements(f.laps) j
), stored as (
 select s.user_id,s.id,s.date,'stored_'||w.source as source_series,w.id as source_record_id,
 l.lap_index,l.start_offset_seconds,l.duration_seconds,null::numeric as elapsed_seconds,l.distance_meters,l.avg_hr::numeric,l.max_hr::numeric,
 null::numeric as avg_speed_mps,l.name as label,l.exercise_type,l.lap_role,l.effort_goal,l.avg_pace as original_pace
 from sessions s join public.workouts w on w.user_id=s.user_id and w.id=any(s.source_workout_ids)
 join public.workout_laps l on l.workout_id=w.id
), interval_source as (
 select s.user_id,s.id,s.date,w.id as source_record_id,
 coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu') as icu
 from sessions s join public.workouts w on w.user_id=s.user_id and w.id=s.intervals_source_workout_id
), intervals as (
 select i.user_id,i.id,i.date,'intervals_icu_'||k.series as source_series,i.source_record_id,
 n::integer as lap_index,
 case when jsonb_typeof(j->'startOffsetSeconds')='number' then (j->>'startOffsetSeconds')::numeric end as start_offset_seconds,
 case when jsonb_typeof(j->'durationSeconds')='number' then (j->>'durationSeconds')::numeric end as duration_seconds,
 null::numeric as elapsed_seconds,
 case when jsonb_typeof(j->'distanceMeters')='number' then (j->>'distanceMeters')::numeric end as distance_meters,
 case when jsonb_typeof(j->'avgHr')='number' then (j->>'avgHr')::numeric end as avg_hr,
 case when jsonb_typeof(j->'maxHr')='number' then (j->>'maxHr')::numeric end as max_hr,
 null::numeric as avg_speed_mps,left(j->>'name',200) as label,left(j->>'exerciseType',100) as exercise_type,
 left(j->>'lapRole',100) as lap_role,left(j->>'effortGoal',100) as effort_goal,left(j->>'avgPace',50) as original_pace
 from interval_source i cross join lateral (values('selected','laps'),('manual','manualLaps'),('automatic','automaticLaps')) k(series,key)
 cross join lateral jsonb_array_elements(case when jsonb_typeof(i.icu->k.key)='array' then i.icu->k.key else '[]'::jsonb end) with ordinality as a(j,n)
 where n<=1000 and jsonb_typeof(j)='object'
)
select d.user_id,d.combined_id,d.date,d.source_series,d.source_record_id,d.lap_index,
 extract(epoch from start_at-min(start_at) over(partition by user_id,combined_id,source_record_id)) as start_offset_seconds,
 d.duration_seconds,d.elapsed_seconds,d.distance_meters,d.avg_hr,d.max_hr,d.avg_speed_mps,d.label,d.exercise_type,d.lap_role,d.effort_goal,d.original_pace
from device d
union all select * from stored
union all select * from intervals;
revoke all on public.trainingiq_combined_laps from public,anon,authenticated,service_role;
grant select on public.trainingiq_combined_laps to authenticated,service_role;
