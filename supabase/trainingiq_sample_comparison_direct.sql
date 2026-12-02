-- Resolve exact source IDs with indexed row lookups, not a joined expansion of all history.
-- If any activity has multiple potential records, leave the comparison unverified.
create or replace function public.refresh_trainingiq_sample_comparison() returns integer
language plpgsql security invoker set search_path=pg_catalog as $$
declare r record; w record; g record; a jsonb; b jsonb; n integer:=0; m integer; fit_at timestamptz; previous public.trainingiq_sample_comparison%rowtype;
begin
 perform pg_advisory_xact_lock(52631243);
 for r in select d.user_id,d.provider,d.activity_id,d.fetched_at
 from public.trainingiq_source_details d where d.detail_status='complete'
 order by d.fetched_at desc,d.provider,d.activity_id
 loop
 select count(*) into m from public.workouts x where x.user_id=r.user_id and
 ((r.provider='strava' and x.source='strava' and x.external_id=r.activity_id) or
 (r.provider='intervals_icu' and coalesce(x.raw_payload->'intervalsIcu',x.raw_payload->'intervals_icu')->>'id'=r.activity_id));
 if m<>1 then continue;end if;
 select x.id,x.date,x.start_time,x.distance_km into w from public.workouts x where x.user_id=r.user_id and
 ((r.provider='strava' and x.source='strava' and x.external_id=r.activity_id) or
 (r.provider='intervals_icu' and coalesce(x.raw_payload->'intervalsIcu',x.raw_payload->'intervals_icu')->>'id'=r.activity_id));
 if w.start_time is null or w.distance_km is null then continue;end if;
 select count(*) into m from public.garmin_activity_summary x where x.user_id=r.user_id and x.start_local::date=w.date and abs(extract(epoch from(x.start_local-(w.date+w.start_time))))<=120;
 if m<>1 then continue;end if;
 select x.activity_id,x.start_local,x.distance_meters into g from public.garmin_activity_summary x where x.user_id=r.user_id and x.start_local::date=w.date and abs(extract(epoch from(x.start_local-(w.date+w.start_time))))<=120;
 if g.distance_meters is null or abs(g.distance_meters-w.distance_km*1000)>greatest(50,g.distance_meters*.02) then continue;end if;
 -- Reject another incompatible record at the same activity start. Only exact cross-source duplicates allowed.
 if exists(select from public.workouts x where x.user_id=r.user_id and x.id<>w.id and x.date=w.date and x.start_time is not null and abs(extract(epoch from((x.date+x.start_time)-g.start_local)))<=120
 and (x.start_time<>w.start_time or x.distance_km is null or abs(x.distance_km-w.distance_km)*1000>20 or abs(x.duration_min-(select duration_min from public.workouts where id=w.id and user_id=r.user_id))>1)) then continue;end if;
 select s.fetched_at,s.points into fit_at,b from public.garmin_fit_streams s where s.user_id=r.user_id and s.activity_id=g.activity_id and s.status='complete';
 if b is null then continue;end if;
 select * into previous from public.trainingiq_sample_comparison where user_id=r.user_id and provider=r.provider and activity_id=r.activity_id;
 if found and previous.source_fetched_at=r.fetched_at and previous.garmin_fetched_at=fit_at and previous.garmin_activity_id=g.activity_id then continue;end if;
 select points into a from public.trainingiq_source_details where user_id=r.user_id and provider=r.provider and activity_id=r.activity_id and fetched_at=r.fetched_at;
 if a is null then continue;end if;
 insert into public.trainingiq_sample_comparison(user_id,provider,activity_id,garmin_activity_id,source_fetched_at,garmin_fetched_at,metrics)
 values(r.user_id,r.provider,r.activity_id,g.activity_id,r.fetched_at,fit_at,public.trainingiq_compare_samples(a,b))
 on conflict(user_id,provider,activity_id) do update set garmin_activity_id=excluded.garmin_activity_id,source_fetched_at=excluded.source_fetched_at,garmin_fetched_at=excluded.garmin_fetched_at,metrics=excluded.metrics,compared_at=now();
 n:=n+1;exit when n>=4;
 end loop;
 return n;
end$$;