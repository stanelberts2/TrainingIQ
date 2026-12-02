-- Preserve explicit FIT strength set messages separately from laps and workout totals.
alter table public.garmin_fit_audit add column strength_sets jsonb check(strength_sets is null or (jsonb_typeof(strength_sets)='array' and jsonb_array_length(strength_sets)<=2000));
create table public.garmin_fit_priority(
 user_id uuid not null, activity_id text not null, requested_at timestamptz not null default now(),
 primary key(user_id,activity_id), foreign key(user_id,activity_id) references public.garmin_activity_summary(user_id,activity_id) on delete cascade
);
alter table public.garmin_fit_priority enable row level security;
revoke all on public.garmin_fit_priority from public,anon,authenticated,service_role;
grant select on public.garmin_fit_priority to service_role;
create view public.trainingiq_strength_fit_review with (security_invoker=true) as
select c.user_id,c.id as workout_id,f.status as fit_status,f.strength_sets
from public.trainingiq_connector_workouts c
join public.trainingiq_garmin_links l on l.user_id=c.user_id and l.canonical_workout_id=c.canonical_workout_id and l.match_status='matched'
join public.garmin_activity_summary g on g.user_id=l.user_id and g.activity_id=l.activity_id and g.activity_type like '%strength%'
left join public.garmin_fit_audit f on f.user_id=g.user_id and f.activity_id=g.activity_id;
revoke all on public.trainingiq_strength_fit_review from public,anon,authenticated,service_role;
grant select on public.trainingiq_strength_fit_review to authenticated,service_role;
