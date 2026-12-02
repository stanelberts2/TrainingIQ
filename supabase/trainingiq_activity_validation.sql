-- Compare source measurements without overwriting values; do not treat ambiguous matches as verified.
create view public.trainingiq_activity_validation with (security_invoker=true) as
select a.user_id,a.activity_id,a.start_local,a.activity_name,l.match_status,a.source as stored_source,
 case when l.match_status='matched' then a.workout_duration_seconds end as stored_duration_seconds,
 a.garmin_duration_seconds,a.moving_seconds,a.elapsed_seconds,
 case when l.match_status='matched' then a.workout_distance_m end as stored_distance_m,a.garmin_distance_m,
 case when l.match_status='matched' then a.workout_avg_hr end as stored_avg_hr,a.garmin_avg_hr,
 case when l.match_status='matched' then a.stored_pace_seconds_per_km end as stored_pace_sec_km,
 a.garmin_reported_pace_seconds_per_km as garmin_pace_sec_km,
 a.timer_pace_seconds_per_km,a.moving_pace_seconds_per_km,a.elapsed_pace_seconds_per_km,
 a.fit_lap_count,a.stored_lap_count,
 case when l.match_status='matched' then coalesce(v.matched,0) end as unique_lap_matches,
 case when l.match_status='matched' then coalesce(v.duration_agrees,0) end as duration_agrees,
 case when l.match_status='matched' then coalesce(v.distance_agrees,0) end as distance_agrees,
 case when l.match_status='matched' then coalesce(v.hr_agrees,0) end as hr_agrees,
 case when l.match_status='matched' then coalesce(v.needs_review,0) end as laps_needing_review
from public.trainingiq_source_audit a join public.trainingiq_garmin_links l on l.user_id=a.user_id and l.activity_id=a.activity_id
left join lateral (
 select count(*) filter(where match_status='matched_by_start_offset') as matched,
 count(*) filter(where match_status='matched_by_start_offset' and timer_difference_seconds<=2) as duration_agrees,
 count(*) filter(where match_status='matched_by_start_offset' and distance_difference_m<=20) as distance_agrees,
 count(*) filter(where match_status='matched_by_start_offset' and hr_difference_bpm<=2) as hr_agrees,
 count(*) filter(where match_status<>'matched_by_start_offset') as needs_review
 from public.trainingiq_fit_lap_audit v where v.user_id=a.user_id and v.activity_id=a.activity_id
) v on true;
revoke all on public.trainingiq_activity_validation from public,anon,authenticated,service_role;
grant select on public.trainingiq_activity_validation to authenticated,service_role;
