-- A non-destructive shared read model for V2 and MCP. Original workouts/laps remain unchanged.
-- Match only a unique mutual canonical group with compatible distance. Uncertain matches remain visible in the audit.
create view public.trainingiq_garmin_links with (security_invoker=true) as
with candidates as (
 select g.user_id,g.activity_id,w.canonical_workout_id,
 bool_or(g.distance_meters is not null and w.distance_km is not null
   and abs(g.distance_meters-w.distance_km*1000)<=greatest(50,g.distance_meters*0.02)) as distance_ok
 from public.garmin_activity_summary g join public.trainingiq_connector_workouts w on w.user_id=g.user_id
 and w.date=g.start_local::date and w.start_time is not null
 and abs(extract(epoch from ((w.date+w.start_time)-g.start_local)))<=120
 group by g.user_id,g.activity_id,w.canonical_workout_id
), counts as (
 select g.user_id,g.activity_id,count(c.canonical_workout_id) as candidate_count,
 min(c.canonical_workout_id) as candidate_id,coalesce(bool_and(c.distance_ok),false) as distance_ok
 from public.garmin_activity_summary g left join candidates c on c.user_id=g.user_id and c.activity_id=g.activity_id
 group by g.user_id,g.activity_id
), mutual as (
 select c.*,count(*) filter(where candidate_count=1 and distance_ok) over(partition by user_id,candidate_id) as garmin_candidates
 from counts c
)
select user_id,activity_id,candidate_count,candidate_id,
 case when candidate_count=0 then 'garmin_only' when candidate_count<>1 then 'ambiguous'
 when not distance_ok then 'distance_conflict' when garmin_candidates<>1 then 'ambiguous'
 else 'matched' end as match_status,
 case when candidate_count=1 and distance_ok and garmin_candidates=1 then candidate_id end as canonical_workout_id
from mutual;

create view public.trainingiq_combined_workouts with (security_invoker=true) as
with members as (
 select c.user_id,c.canonical_workout_id,w.id,w.source,w.date,w.start_time,w.sport,w.title,w.workout_type,w.duration_min,
 w.distance_km,w.avg_hr,w.max_hr,w.avg_pace,w.load,w.updated_at,c.display_sport,c.lap_count,c.segment_count,
 coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu') as icu,
 (w.raw_payload->'reviewContext'->>'avgHrFilledFromDataCheck'='true' or w.raw_payload->'reviewContext'->>'avgHrFilledFromWorkoutDetail'='true') as hr_reviewed,
 case when w.raw_payload->'reviewContext'->>'reviewStatus'='confirmed' then 1 else 0 end as confirmed
 from public.trainingiq_connector_workouts c join public.workouts w on w.user_id=c.user_id and w.id=c.id
), groups as (
 select m.user_id,m.canonical_workout_id,
 array_agg(m.id order by m.id) as source_workout_ids,
 array_agg(distinct m.source order by m.source) as workout_sources,
 count(*) as source_workout_count
 from members m group by m.user_id,m.canonical_workout_id
), unified as (
 select p.user_id,p.id,p.date,p.start_time,p.display_sport as sport,
 coalesce(nullif(t.title,''),nullif(p.title,''),g.activity_name,'Training') as title,
 case when t.id is not null then t.source else p.source end as title_source,
 p.workout_type,p.source as original_source,
 g.activity_id as garmin_activity_id,g.activity_type as garmin_activity_type,
 case when g.activity_id is not null then 'matched' else 'trainingiq_only' end as match_status,
 grp.source_workout_ids,grp.source_workout_count,
 grp.workout_sources
 ||case when g.activity_id is not null and not ('garmin'=any(grp.workout_sources)) then array['garmin']::text[] else array[]::text[] end
 ||case when i.id is not null and not ('intervals_icu'=any(grp.workout_sources)) then array['intervals_icu']::text[] else array[]::text[] end as sources,
 coalesce(g.duration_seconds,case when d.duration_min>0 then d.duration_min*60 end) as duration_seconds,
 case when g.duration_seconds is not null then 'garmin_timer' when d.duration_min>0 then d.source else null end as duration_source,
 coalesce(g.distance_meters,case when d.distance_km>=0 then d.distance_km*1000 end) as distance_meters,
 case when g.distance_meters is not null then 'garmin' when d.distance_km>=0 then d.source else null end as distance_source,
 coalesce(h.avg_hr,case when g.avg_hr between 35 and 230 then g.avg_hr end,case when d.avg_hr between 35 and 230 then d.avg_hr end) as avg_hr,
 case when h.avg_hr is not null then 'reviewed_correction' when g.avg_hr between 35 and 230 then 'garmin' when d.avg_hr between 35 and 230 then d.source else null end as avg_hr_source,
 coalesce(case when g.max_hr between 35 and 230 then g.max_hr end,case when d.max_hr between 35 and 230 then d.max_hr end) as max_hr,
 case when g.max_hr between 35 and 230 then 'garmin' when d.max_hr between 35 and 230 then d.source else null end as max_hr_source,
 g.moving_seconds,g.elapsed_seconds,g.avg_speed_mps,
 d.avg_pace as original_pace,d.source as original_pace_source,
 case when jsonb_typeof(i.icu->'load')='number' then (i.icu->>'load')::numeric end as intervals_load,
 i.id as intervals_source_workout_id,
 case when jsonb_typeof(i.icu->'manualLaps')='array' then jsonb_array_length(i.icu->'manualLaps') end as intervals_manual_lap_count,
 case when jsonb_typeof(i.icu->'laps')='array' then jsonb_array_length(i.icu->'laps') end as intervals_lap_count,
 f.status as garmin_fit_status,
 case when f.status in ('complete','no_laps') then jsonb_array_length(f.laps) end as garmin_lap_count,
 p.lap_count as stored_lap_count,p.segment_count as stored_segment_count,
 g.fetched_at as garmin_fetched_at
 from groups grp join members p on p.user_id=grp.user_id and p.id=grp.canonical_workout_id
 left join public.trainingiq_garmin_links link on link.user_id=grp.user_id and link.canonical_workout_id=grp.canonical_workout_id and link.match_status='matched'
 left join public.garmin_activity_summary g on g.user_id=link.user_id and g.activity_id=link.activity_id
 left join public.garmin_fit_audit f on f.user_id=g.user_id and f.activity_id=g.activity_id
 left join lateral (select m.id,m.title,m.source from members m where m.user_id=grp.user_id and m.canonical_workout_id=grp.canonical_workout_id and nullif(m.title,'') is not null
 order by m.confirmed desc,(m.source='strava') desc,(m.id=p.id) desc,m.updated_at desc nulls last,m.id limit 1) t on true
 left join lateral (select m.* from members m where m.user_id=grp.user_id and m.canonical_workout_id=grp.canonical_workout_id
 order by (m.id=p.id) desc,m.id limit 1) d on true
 left join lateral (select m.avg_hr from members m where m.user_id=grp.user_id and m.canonical_workout_id=grp.canonical_workout_id and m.hr_reviewed and m.avg_hr between 35 and 230
 order by m.updated_at desc nulls last,m.id limit 1) h on true
 left join lateral (select m.id,m.icu from members m where m.user_id=grp.user_id and m.canonical_workout_id=grp.canonical_workout_id and jsonb_typeof(m.icu)='object'
 order by m.icu->>'syncedAt' desc nulls last,(m.id=p.id) desc,m.id limit 1) i on true
), all_sessions as (
 select * from unified
 union all
 select g.user_id,'garmin:'||g.activity_id,g.start_local::date,g.start_local::time,
 case when g.activity_type like '%running%' then 'running' when g.activity_type like '%cycling%' then 'cycling'
 when g.activity_type like '%strength%' then 'strength' when g.activity_type like '%swimming%' then 'swimming'
 when g.activity_type like '%snowboard%' then 'snowboarding' else 'other' end,
 coalesce(g.activity_name,'Garmin-activiteit'),'garmin',coalesce(g.activity_type,'general'),'garmin',
 g.activity_id,g.activity_type,'garmin_only',array[]::text[],0::bigint,array['garmin']::text[],
 g.duration_seconds,case when g.duration_seconds is not null then 'garmin_timer' end,g.distance_meters,
 case when g.distance_meters is not null then 'garmin' end,g.avg_hr,case when g.avg_hr is not null then 'garmin' end,
 g.max_hr,case when g.max_hr is not null then 'garmin' end,g.moving_seconds,g.elapsed_seconds,g.avg_speed_mps,
 null::text,null::text,null::numeric,null::text,null::int,null::int,f.status,
 case when f.status in ('complete','no_laps') then jsonb_array_length(f.laps) end,0::bigint,0::bigint,g.fetched_at
 from public.garmin_activity_summary g join public.trainingiq_garmin_links l on l.user_id=g.user_id and l.activity_id=g.activity_id and l.match_status='garmin_only'
 left join public.garmin_fit_audit f on f.user_id=g.user_id and f.activity_id=g.activity_id
)
select a.*,
 a.duration_seconds/60 as duration_min,a.distance_meters/1000 as distance_km,
 case when a.sport='running' and a.distance_meters>0 and a.duration_seconds>0 then a.duration_seconds*1000/a.distance_meters end as timer_or_source_pace_sec_km,
 case when a.sport='running' and a.distance_meters>0 and a.moving_seconds>0 then a.moving_seconds*1000/a.distance_meters end as moving_pace_sec_km,
 case when a.sport='running' and a.distance_meters>0 and a.elapsed_seconds>0 then a.elapsed_seconds*1000/a.distance_meters end as elapsed_pace_sec_km,
 case when a.sport='running' and a.avg_speed_mps>0 then 1000/a.avg_speed_mps end as garmin_reported_pace_sec_km
from all_sessions a;
revoke all on public.trainingiq_garmin_links,public.trainingiq_combined_workouts from public,anon,authenticated,service_role;
grant select on public.trainingiq_garmin_links,public.trainingiq_combined_workouts to authenticated,service_role;
