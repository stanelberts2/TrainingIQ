-- Compare lap starts (not merely lap index). Keep unmatched/ambiguous laps visible.
create view public.trainingiq_fit_lap_audit with (security_invoker=true) as
with fit as (
 select a.user_id,a.activity_id,a.workout_id,a.candidate_count as workout_candidate_count,
 (j->>'lap_index')::int as garmin_lap_index,(j->>'start_time')::timestamptz as garmin_start_at,
 (j->>'timer_seconds')::numeric as garmin_timer_seconds,(j->>'elapsed_seconds')::numeric as garmin_elapsed_seconds,
 (j->>'distance_meters')::numeric as garmin_distance_m,(j->>'avg_hr')::numeric as garmin_avg_hr
 from public.trainingiq_source_audit a join public.garmin_fit_audit f on f.user_id=a.user_id and f.activity_id=a.activity_id
 cross join lateral jsonb_array_elements(f.laps) j where f.status='complete'
), offsets as (
 select f.*,extract(epoch from garmin_start_at-min(garmin_start_at) over(partition by user_id,activity_id)) as garmin_start_offset_seconds
 from fit f
), candidates as (
 select o.*,l.lap_index as stored_lap_index,l.start_offset_seconds as stored_start_offset_seconds,l.duration_seconds as stored_duration_seconds,
 l.distance_meters as stored_distance_m,l.avg_hr as stored_avg_hr,coalesce(l.candidates,0) as lap_candidate_count
 from offsets o left join lateral (
  select l.*,count(*) over() as candidates from public.workout_laps l
  where l.workout_id=o.workout_id and abs(l.start_offset_seconds-o.garmin_start_offset_seconds)<=2
  order by abs(l.start_offset_seconds-o.garmin_start_offset_seconds),l.lap_index limit 1
 ) l on true
), checked as (
 select c.*,count(*) filter(where lap_candidate_count=1) over(partition by user_id,activity_id,stored_lap_index) as reverse_candidate_count
 from candidates c
)
select c.*,
 case when workout_id is null then 'no_workout' when lap_candidate_count=0 then 'unmatched'
 when lap_candidate_count<>1 or reverse_candidate_count<>1 then 'ambiguous'
 else 'matched_by_start_offset' end as match_status,
 case when lap_candidate_count=1 and reverse_candidate_count=1 then abs(garmin_timer_seconds-stored_duration_seconds) end as timer_difference_seconds,
 case when lap_candidate_count=1 and reverse_candidate_count=1 then abs(garmin_elapsed_seconds-stored_duration_seconds) end as elapsed_difference_seconds,
 case when lap_candidate_count=1 and reverse_candidate_count=1 then abs(garmin_distance_m-stored_distance_m) end as distance_difference_m,
 case when lap_candidate_count=1 and reverse_candidate_count=1 then abs(garmin_avg_hr-stored_avg_hr) end as hr_difference_bpm
from checked c;
revoke all on public.trainingiq_fit_lap_audit from public,anon,authenticated,service_role;
grant select on public.trainingiq_fit_lap_audit to authenticated,service_role;
grant select on public.trainingiq_source_audit to service_role;
