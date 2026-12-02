-- Observations start at the actual import date, never reconstruct past threshold tests.
create table public.garmin_hr_zone_history (
 user_id uuid not null references auth.users(id) on delete cascade,
 observed_on date not null, fetched_at timestamptz not null,
 zones jsonb not null check(jsonb_typeof(zones)='array' and jsonb_array_length(zones)<=50),
 primary key(user_id,observed_on)
);
alter table public.garmin_hr_zone_history enable row level security;
revoke all on public.garmin_hr_zone_history from public,anon,authenticated,service_role;
grant select on public.garmin_hr_zone_history to authenticated;
grant select,insert,update on public.garmin_hr_zone_history to service_role;
create policy garmin_zone_history_owner on public.garmin_hr_zone_history for select to authenticated using ((select auth.uid())=user_id);
insert into public.garmin_hr_zone_history(user_id,observed_on,fetched_at,zones)
select user_id,(fetched_at at time zone 'Europe/Amsterdam')::date,fetched_at,zones from public.garmin_hr_zone_snapshot where status='complete'
on conflict(user_id,observed_on) do nothing;
create function trainingiq_private.record_garmin_zone_history() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new.status='complete' then
 insert into public.garmin_hr_zone_history(user_id,observed_on,fetched_at,zones)
 values(new.user_id,(new.fetched_at at time zone 'Europe/Amsterdam')::date,new.fetched_at,new.zones)
 on conflict(user_id,observed_on) do update set fetched_at=excluded.fetched_at,zones=excluded.zones
 where public.garmin_hr_zone_history.fetched_at<=excluded.fetched_at;
 end if;
 return new;
end$$;
revoke all on function trainingiq_private.record_garmin_zone_history() from public,anon,authenticated;
grant execute on function trainingiq_private.record_garmin_zone_history() to service_role;
grant usage on schema trainingiq_private to service_role;
create trigger record_garmin_zone_history after insert or update on public.garmin_hr_zone_snapshot
for each row execute function trainingiq_private.record_garmin_zone_history();

-- Data validation, not a performance calculation. Sample average is explicitly unweighted.
create view public.trainingiq_fit_stream_validation with (security_invoker=true) as
with points as (
 select s.user_id,s.activity_id,s.point_count,s.coverage,s.fetched_at,
 p.ord, (p.value->>'t')::numeric as t,(p.value->>'hr')::numeric as hr,
 (p.value->>'distance_m')::numeric as distance_m,
 (p.value->>'t')::numeric-lag((p.value->>'t')::numeric) over(partition by s.user_id,s.activity_id order by p.ord) as gap
 from public.garmin_fit_streams s cross join lateral jsonb_array_elements(s.points) with ordinality p(value,ord)
 where s.status='complete'
), stats as (
 select user_id,activity_id,count(*) as sample_count,count(hr) as hr_samples,
 min(t) as first_offset_s,max(t) as last_offset_s,
 count(*) filter(where gap<0) as out_of_order,count(*) filter(where gap=0) as duplicate_offsets,
 max(gap) as longest_gap_s,round(avg(hr),2) as unweighted_hr, max(hr) as sample_max_hr,
 max(distance_m) as max_recorded_distance_m,count(distance_m) as distance_samples
 from points group by user_id,activity_id
)
select s.*,g.start_local,g.activity_name,g.activity_type,g.avg_hr as garmin_summary_avg_hr,g.max_hr as garmin_summary_max_hr,
 g.distance_meters as garmin_summary_distance_m,g.elapsed_seconds as garmin_elapsed_s,
 abs(s.sample_max_hr-g.max_hr) as max_hr_difference_bpm,
 abs(s.max_recorded_distance_m-g.distance_meters) as max_distance_difference_m,
 abs(s.unweighted_hr-g.avg_hr) as unweighted_hr_difference_bpm
from stats s join public.garmin_activity_summary g on g.user_id=s.user_id and g.activity_id=s.activity_id;
revoke all on public.trainingiq_fit_stream_validation from public,anon,authenticated,service_role;
grant select on public.trainingiq_fit_stream_validation to authenticated,service_role;
