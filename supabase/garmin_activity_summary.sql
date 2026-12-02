-- Direct Garmin activity summaries are only used for source comparison.
-- No workout/analysis mutation, no routes/GPS/raw payload stored.
create table public.garmin_activity_summary (
 user_id uuid not null references auth.users(id) on delete cascade,
 activity_id text not null check(activity_id ~ '^[0-9]{1,24}$'),
 start_local timestamp without time zone not null,
 activity_type text,
 activity_name text,
 duration_seconds numeric check(duration_seconds>=0),
 moving_seconds numeric check(moving_seconds>=0),
 elapsed_seconds numeric check(elapsed_seconds>=0),
 distance_meters numeric check(distance_meters>=0),
 avg_hr numeric check(avg_hr between 35 and 230),
 max_hr numeric check(max_hr between 35 and 230),
 avg_speed_mps numeric check(avg_speed_mps>=0),
 fetched_at timestamptz not null default now(),
 primary key(user_id,activity_id)
);
alter table public.garmin_activity_summary enable row level security;
revoke all on public.garmin_activity_summary from public,anon,authenticated,service_role;
grant select on public.garmin_activity_summary to authenticated;
grant select,insert,update on public.garmin_activity_summary to service_role;
create policy garmin_activity_summary_owner on public.garmin_activity_summary for select to authenticated using ((select auth.uid())=user_id);
create index garmin_activity_summary_start_idx on public.garmin_activity_summary(user_id,start_local);
