-- Audit only: never mutate workouts or performance analysis.
create table public.garmin_fit_audit (
 user_id uuid not null,
 activity_id text not null,
 status text not null check(status in ('complete','no_laps','unavailable','invalid_fit','too_large','network_error')),
 laps jsonb not null default '[]'::jsonb check(jsonb_typeof(laps)='array' and jsonb_array_length(laps)<=1000),
 fetched_at timestamptz not null default now(),
 primary key(user_id,activity_id),
 foreign key(user_id,activity_id) references public.garmin_activity_summary(user_id,activity_id) on delete cascade
);
alter table public.garmin_fit_audit enable row level security;
revoke all on public.garmin_fit_audit from public,anon,authenticated,service_role;
grant select on public.garmin_fit_audit to authenticated;
grant select,insert,update on public.garmin_fit_audit to service_role;
create policy garmin_fit_audit_owner on public.garmin_fit_audit for select to authenticated using ((select auth.uid())=user_id);

-- Expose separate pace definitions, without replacing the original.
create view public.trainingiq_source_audit with (security_invoker=true) as
select g.user_id,g.activity_id,g.start_local,g.activity_type,g.activity_name,
 w.id as workout_id,w.source,w.title,w.sport,w.workout_type,w.avg_pace as stored_pace,
 w.avg_hr as workout_avg_hr,g.avg_hr as garmin_avg_hr,w.distance_km*1000 as workout_distance_m,g.distance_meters as garmin_distance_m,
 w.duration_min*60 as workout_duration_seconds,g.duration_seconds as garmin_duration_seconds,g.moving_seconds,g.elapsed_seconds,
 case when w.avg_pace ~ '^[0-9]{1,2}:[0-5][0-9]($|/km$)' then split_part(w.avg_pace,':',1)::numeric*60+substring(w.avg_pace from ':([0-5][0-9])')::numeric end as stored_pace_seconds_per_km,
 case when g.distance_meters>0 then g.duration_seconds*1000/g.distance_meters end as timer_pace_seconds_per_km,
 case when g.distance_meters>0 then g.moving_seconds*1000/g.distance_meters end as moving_pace_seconds_per_km,
 case when g.distance_meters>0 then g.elapsed_seconds*1000/g.distance_meters end as elapsed_pace_seconds_per_km,
 case when g.avg_speed_mps>0 then 1000/g.avg_speed_mps end as garmin_reported_pace_seconds_per_km,
 case when w.distance_km>0 then w.duration_min*60/w.distance_km end as workout_duration_pace_seconds_per_km,
 coalesce(w.candidate_count,0) as candidate_count,
 w.start_gap_seconds,
 f.status as fit_status,case when f.status in ('complete','no_laps') then jsonb_array_length(f.laps) end as fit_lap_count,
 (select count(*) from public.workout_laps l where l.workout_id=w.id) as stored_lap_count,
 g.fetched_at as garmin_fetched_at,f.fetched_at as fit_fetched_at
from public.garmin_activity_summary g
left join lateral (
 select a.*,count(*) over() as candidate_count,abs(extract(epoch from ((a.date+a.start_time)-g.start_local))) as start_gap_seconds
 from public.workouts a
 where a.user_id=g.user_id and a.date=g.start_local::date and a.start_time is not null
 and abs(extract(epoch from ((a.date+a.start_time)-g.start_local)))<=120
 order by abs(extract(epoch from ((a.date+a.start_time)-g.start_local))),case when a.source='strava' then 0 else 1 end,a.id limit 1
) w on true
left join public.garmin_fit_audit f on f.user_id=g.user_id and f.activity_id=g.activity_id;
revoke all on public.trainingiq_source_audit from public,anon,authenticated;
grant select on public.trainingiq_source_audit to authenticated;
