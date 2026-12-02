-- Compare exact, unique relative timestamps; don't interpolate or claim matching clock origins.
create function public.trainingiq_compare_samples(a jsonb,b jsonb) returns jsonb
language sql immutable security invoker set search_path=pg_catalog as $$
with x as materialized (select (v->>'t')::numeric t,v from jsonb_array_elements(a) v),
y as materialized (select (v->>'t')::numeric t,v from jsonb_array_elements(b) v),
xx as (select t,min(v::text)::jsonb v from x where t is not null group by t having count(*)=1),
yy as (select t,min(v::text)::jsonb v from y where t is not null group by t having count(*)=1)
select jsonb_build_object('source_points',jsonb_array_length(a),'garmin_points',jsonb_array_length(b),
 'exact_offsets',count(*),'hr_pairs',count(*) filter(where xx.v ? 'hr' and yy.v ? 'hr'),
 'hr_agrees',count(*) filter(where abs((xx.v->>'hr')::numeric-(yy.v->>'hr')::numeric)<=2),
 'distance_pairs',count(*) filter(where xx.v ? 'distance_m' and yy.v ? 'distance_m'),
 'distance_agrees',count(*) filter(where abs((xx.v->>'distance_m')::numeric-(yy.v->>'distance_m')::numeric)<=20),
 'speed_pairs',count(*) filter(where xx.v ? 'speed_mps' and yy.v ? 'speed_mps'),
 'speed_agrees',count(*) filter(where abs((xx.v->>'speed_mps')::numeric-(yy.v->>'speed_mps')::numeric)<=0.15),
 'power_pairs',count(*) filter(where xx.v ? 'power_w' and yy.v ? 'power_w'),
 'power_agrees',count(*) filter(where abs((xx.v->>'power_w')::numeric-(yy.v->>'power_w')::numeric)<=5))
from xx join yy using(t)
$$;
revoke all on function public.trainingiq_compare_samples(jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.trainingiq_compare_samples(jsonb,jsonb) to service_role;
create table public.trainingiq_sample_comparison(
 user_id uuid not null references auth.users(id) on delete cascade,provider text not null,activity_id text not null,garmin_activity_id text not null,
 source_fetched_at timestamptz not null,garmin_fetched_at timestamptz not null,compared_at timestamptz not null default now(),metrics jsonb not null,
 primary key(user_id,provider,activity_id)
);
alter table public.trainingiq_sample_comparison enable row level security;
revoke all on public.trainingiq_sample_comparison from public,anon,authenticated,service_role;
grant select on public.trainingiq_sample_comparison to authenticated;
grant select,insert,update on public.trainingiq_sample_comparison to service_role;
create policy sample_comparison_owner on public.trainingiq_sample_comparison for select to authenticated using ((select auth.uid())=user_id);
-- Isolate the expensive canonical candidate query from JSON expansion; only process a bounded batch.
create function public.refresh_trainingiq_sample_comparison() returns integer
language plpgsql security invoker set search_path=pg_catalog as $$
declare r record; a jsonb; b jsonb; n integer:=0;
begin
 perform pg_advisory_xact_lock(52631243);
 for r in
 select c.user_id,c.provider,c.activity_id,c.garmin_activity_id,d.fetched_at as src_at,s.fetched_at as fit_at
 from public.trainingiq_source_detail_candidates c
 join public.trainingiq_source_details d using(user_id,provider,activity_id)
 join public.garmin_fit_streams s on s.user_id=c.user_id and s.activity_id=c.garmin_activity_id
 left join public.trainingiq_sample_comparison v on v.user_id=c.user_id and v.provider=c.provider and v.activity_id=c.activity_id
 where c.candidates=1 and d.detail_status='complete' and s.status='complete'
 and (v.activity_id is null or v.source_fetched_at<>d.fetched_at or v.garmin_fetched_at<>s.fetched_at or v.garmin_activity_id<>c.garmin_activity_id)
 order by c.activity_date desc,c.provider,c.activity_id limit 4
 loop
 select points into a from public.trainingiq_source_details where user_id=r.user_id and provider=r.provider and activity_id=r.activity_id and fetched_at=r.src_at;
 select points into b from public.garmin_fit_streams where user_id=r.user_id and activity_id=r.garmin_activity_id and fetched_at=r.fit_at;
 if a is null or b is null then continue;end if;
 insert into public.trainingiq_sample_comparison(user_id,provider,activity_id,garmin_activity_id,source_fetched_at,garmin_fetched_at,metrics)
 values(r.user_id,r.provider,r.activity_id,r.garmin_activity_id,r.src_at,r.fit_at,public.trainingiq_compare_samples(a,b))
 on conflict(user_id,provider,activity_id) do update set garmin_activity_id=excluded.garmin_activity_id,source_fetched_at=excluded.source_fetched_at,garmin_fetched_at=excluded.garmin_fetched_at,metrics=excluded.metrics,compared_at=now();
 n:=n+1;
 end loop;
 return n;
end$$;
revoke all on function public.refresh_trainingiq_sample_comparison() from public,anon,authenticated,service_role;
select cron.schedule('trainingiq-sample-comparison','50 7,10,13,16,19,22 * * *','select public.refresh_trainingiq_sample_comparison();');
