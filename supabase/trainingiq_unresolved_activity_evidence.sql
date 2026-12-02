-- Evidence for unresolved source links: source ID, start time, distances and time definitions.
-- No deletion or automatic merging of a partial workout into its full-session recording.
create view public.trainingiq_unresolved_activity_evidence with (security_invoker=true) as
select g.user_id,g.activity_id,g.start_local,w.id as workout_id,w.source,w.sport,w.title,w.duration_min,
 g.duration_seconds/60 as garmin_timer_min,g.moving_seconds/60 as garmin_moving_min,g.elapsed_seconds/60 as garmin_elapsed_min,
 w.distance_km,g.distance_meters/1000 as garmin_distance_km,w.avg_hr,g.avg_hr as garmin_avg_hr,
 coalesce(w.raw_payload->'intervalsIcu'->'raw'->>'external_id',w.raw_payload->'intervals_icu'->'raw'->>'external_id','')=g.activity_id as intervals_garmin_id_matches,
 coalesce(w.raw_payload->'strava_activity'->>'external_id','')=g.activity_id as strava_garmin_id_matches
from public.trainingiq_garmin_links l join public.garmin_activity_summary g on g.user_id=l.user_id and g.activity_id=l.activity_id
join public.workouts w on w.user_id=g.user_id and w.date=g.start_local::date and w.start_time is not null and abs(extract(epoch from ((w.date+w.start_time)-g.start_local)))<=120
where l.match_status in ('ambiguous','distance_conflict');
revoke all on public.trainingiq_unresolved_activity_evidence from public,anon,authenticated,service_role;
grant select on public.trainingiq_unresolved_activity_evidence to authenticated,service_role;
