-- Append-only fallback importer: existing workouts and lap corrections are never overwritten.
create function public.insert_new_strava_workout(p_user_id uuid,p_workout jsonb,p_laps jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare w public.workouts%rowtype; inserted text;
begin
 if p_user_id is null or not exists(select from public.garmin_personal_owner o where o.owner_id=p_user_id)
 or jsonb_typeof(p_workout)<>'object' or jsonb_typeof(p_laps)<>'array' or jsonb_array_length(p_laps)>1000 then raise exception 'invalid import';end if;
 w:=jsonb_populate_record(null::public.workouts,p_workout);
 if w.user_id is distinct from p_user_id or w.source is distinct from 'strava' or w.external_id is null
 or w.external_id !~ '^\d{1,24}$' or w.id is distinct from 'strava-'||w.external_id then raise exception 'invalid identity';end if;
 if exists(select from public.workouts x where x.user_id=p_user_id and x.source='strava' and x.external_id=w.external_id) then return false;end if;
 insert into public.workouts(id,user_id,source,external_id,date,start_time,sport,title,workout_type,duration_min,distance_km,avg_hr,max_hr,load,avg_pace,elevation_gain,notes,raw_payload,updated_at,interval_family,rep_distance_meters,rep_count,quality_volume_meters,rep_duration_seconds,quality_duration_seconds)
 values(w.id,p_user_id,'strava',w.external_id,w.date,w.start_time,w.sport,w.title,coalesce(w.workout_type,'general'),coalesce(w.duration_min,0),coalesce(w.distance_km,0),coalesce(w.avg_hr,0),coalesce(w.max_hr,0),coalesce(w.load,0),coalesce(w.avg_pace,''),coalesce(w.elevation_gain,0),coalesce(w.notes,''),coalesce(w.raw_payload,'{}'),now(),coalesce(w.interval_family,''),coalesce(w.rep_distance_meters,0),coalesce(w.rep_count,0),coalesce(w.quality_volume_meters,0),coalesce(w.rep_duration_seconds,0),coalesce(w.quality_duration_seconds,0))
 on conflict do nothing returning id into inserted;
 if inserted is null then return false;end if;
 if exists(select 1 from jsonb_to_recordset(p_laps) as l(workout_id text,lap_index integer) where l.workout_id is distinct from inserted or l.lap_index is null or l.lap_index<=0) then raise exception 'invalid lap identity';end if;
 insert into public.workout_laps(workout_id,lap_index,name,start_offset_seconds,duration_seconds,distance_meters,avg_hr,max_hr,avg_pace,raw_payload,exercise_type,lap_role,effort_goal)
 select inserted,l.lap_index,coalesce(l.name,''),coalesce(l.start_offset_seconds,0),coalesce(l.duration_seconds,0),coalesce(l.distance_meters,0),coalesce(l.avg_hr,0),coalesce(l.max_hr,0),coalesce(l.avg_pace,''),coalesce(l.raw_payload,'{}'),coalesce(l.exercise_type,''),coalesce(l.lap_role,'work'),coalesce(l.effort_goal,'')
 from jsonb_populate_recordset(null::public.workout_laps,p_laps) l;
 return true;
end$$;
revoke all on function public.insert_new_strava_workout(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.insert_new_strava_workout(uuid,jsonb,jsonb) to service_role;
