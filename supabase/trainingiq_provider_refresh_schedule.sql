-- Run the verified independent source snapshot refresh three times per day.
select cron.schedule('trainingiq-provider-refresh','10 6,12,18 * * *','select public.enqueue_trainingiq_provider_refresh();');
-- Compare observed provider metrics with canonical fields. Duration differences are displayed,
-- not forced to agree because the source time definitions differ.
create view public.trainingiq_provider_comparison with (security_invoker=true) as
select a.user_id,a.provider,a.activity_id,a.activity_date,a.title,a.sport,a.match_status,a.candidates,a.canonical_workout_id,
 a.duration_seconds,a.distance_m,a.avg_hr,a.load,a.fetched_at,
 c.sport as combined_sport,c.duration_seconds as combined_duration_seconds,c.moving_seconds as garmin_moving_seconds,
 c.elapsed_seconds as garmin_elapsed_seconds,c.distance_meters as combined_distance_m,c.avg_hr as combined_avg_hr,
 c.intervals_load as stored_intervals_load,
 abs(a.duration_seconds-c.duration_seconds) as duration_gap_s,
 abs(a.distance_m-c.distance_meters) as distance_gap_m,
 abs(a.avg_hr-c.avg_hr) as hr_gap_bpm
from public.trainingiq_provider_refresh_audit a left join public.trainingiq_combined_workouts c on c.user_id=a.user_id and c.id=a.canonical_workout_id;
revoke all on public.trainingiq_provider_comparison from public,anon,authenticated,service_role;
grant select on public.trainingiq_provider_comparison to authenticated,service_role;
