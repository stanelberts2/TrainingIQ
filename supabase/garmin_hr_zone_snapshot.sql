-- Configuration snapshot: Garmin's HR zones may include the threshold HR used by the zone settings.
-- This is NOT a measured lactate threshold test/history or Garmin Training Readiness.
create table public.garmin_hr_zone_snapshot (
 user_id uuid primary key references auth.users(id) on delete cascade,
 status text not null check(status in ('complete','unavailable','invalid_response','network_error')),
 zones jsonb not null default '[]'::jsonb check(jsonb_typeof(zones)='array' and jsonb_array_length(zones)<=50),
 fetched_at timestamptz not null default now()
);
alter table public.garmin_hr_zone_snapshot enable row level security;
revoke all on public.garmin_hr_zone_snapshot from public,anon,authenticated,service_role;
grant select on public.garmin_hr_zone_snapshot to authenticated;
grant select,insert,update on public.garmin_hr_zone_snapshot to service_role;
create policy garmin_hr_zone_owner on public.garmin_hr_zone_snapshot for select to authenticated using ((select auth.uid())=user_id);
