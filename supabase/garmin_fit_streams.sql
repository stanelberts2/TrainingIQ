-- Owner-scoped, bounded time-series data. No position, GPS, raw FIT or performance writes.
create table public.garmin_fit_streams (
 user_id uuid not null,
 activity_id text not null,
 status text not null check(status in ('complete','no_records','unavailable','invalid_fit','too_large','network_error')),
 points jsonb not null default '[]'::jsonb check(jsonb_typeof(points)='array' and jsonb_array_length(points)<=50000),
 timer_events jsonb not null default '[]'::jsonb check(jsonb_typeof(timer_events)='array' and jsonb_array_length(timer_events)<=5000),
 point_count integer generated always as (jsonb_array_length(points)) stored,
 coverage jsonb not null default '{}'::jsonb,
 fetched_at timestamptz not null default now(),
 primary key(user_id,activity_id),
 foreign key(user_id,activity_id) references public.garmin_activity_summary(user_id,activity_id) on delete cascade
);
alter table public.garmin_fit_streams enable row level security;
revoke all on public.garmin_fit_streams from public,anon,authenticated,service_role;
grant select on public.garmin_fit_streams to authenticated;
grant select,insert,update on public.garmin_fit_streams to service_role;
create policy garmin_fit_streams_owner on public.garmin_fit_streams for select to authenticated using ((select auth.uid())=user_id);
create view public.trainingiq_fit_coverage with (security_invoker=true) as
select g.user_id,g.activity_id,g.start_local,g.activity_name,g.activity_type,
 coalesce(l.match_status,'unknown') as match_status, l.candidate_count,
 f.status as fit_status,case when f.status in ('complete','no_laps') then jsonb_array_length(f.laps) end as lap_count,
 s.status as stream_status,s.point_count,s.coverage,s.fetched_at as stream_fetched_at,
 g.fetched_at as summary_fetched_at
from public.garmin_activity_summary g left join public.trainingiq_garmin_links l on l.user_id=g.user_id and l.activity_id=g.activity_id
left join public.garmin_fit_audit f on f.user_id=g.user_id and f.activity_id=g.activity_id
left join public.garmin_fit_streams s on s.user_id=g.user_id and s.activity_id=g.activity_id;
revoke all on public.trainingiq_fit_coverage from public,anon,authenticated,service_role;
grant select on public.trainingiq_fit_coverage to authenticated,service_role;
