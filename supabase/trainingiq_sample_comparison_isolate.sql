-- Force the candidate view to be evaluated once, independently of wide JSON tables.
create or replace function public.refresh_trainingiq_sample_comparison() returns integer
language plpgsql security invoker set search_path=pg_catalog as $$
declare r record; a jsonb; b jsonb; n integer:=0; links jsonb; src_at timestamptz; fit_at timestamptz; previous public.trainingiq_sample_comparison%rowtype;
begin
 perform pg_advisory_xact_lock(52631243);
 select coalesce(jsonb_agg(to_jsonb(k)),'[]') into links from (
 select user_id,provider,activity_id,garmin_activity_id,activity_date
 from public.trainingiq_source_detail_candidates
 where candidates=1 and has_garmin_fit and detail_status='complete'
 order by activity_date desc,provider,activity_id
 ) k;
 for r in select * from jsonb_to_recordset(links) as x(user_id uuid,provider text,activity_id text,garmin_activity_id text,activity_date date)
 loop
 select fetched_at,points into src_at,a from public.trainingiq_source_details where user_id=r.user_id and provider=r.provider and activity_id=r.activity_id and detail_status='complete';
 select fetched_at,points into fit_at,b from public.garmin_fit_streams where user_id=r.user_id and activity_id=r.garmin_activity_id and status='complete';
 if a is null or b is null then continue;end if;
 select * into previous from public.trainingiq_sample_comparison where user_id=r.user_id and provider=r.provider and activity_id=r.activity_id;
 if found and previous.source_fetched_at=src_at and previous.garmin_fetched_at=fit_at and previous.garmin_activity_id=r.garmin_activity_id then continue;end if;
 insert into public.trainingiq_sample_comparison(user_id,provider,activity_id,garmin_activity_id,source_fetched_at,garmin_fetched_at,metrics)
 values(r.user_id,r.provider,r.activity_id,r.garmin_activity_id,src_at,fit_at,public.trainingiq_compare_samples(a,b))
 on conflict(user_id,provider,activity_id) do update set garmin_activity_id=excluded.garmin_activity_id,source_fetched_at=excluded.source_fetched_at,garmin_fetched_at=excluded.garmin_fetched_at,metrics=excluded.metrics,compared_at=now();
 n:=n+1;exit when n>=4;
 end loop;
 return n;
end$$;
