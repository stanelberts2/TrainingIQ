-- User-provided laboratory threshold, separate from provider settings.
-- Do not seed personal measurements in public source code or migration history.
create table public.trainingiq_personal_thresholds(
 user_id uuid not null references auth.users(id) on delete cascade,
 sport text not null check(sport in ('running','cycling')),
 lthr_bpm integer not null check(lthr_bpm between 30 and 240),
 source text not null check(source in ('user_reported_lab','user_manual')),
 measured_on date,
 threshold_pace_sec_km integer check(threshold_pace_sec_km between 60 and 1800),
 updated_at timestamptz not null default now(),
 primary key(user_id,sport)
);
alter table public.trainingiq_personal_thresholds enable row level security;
revoke all on public.trainingiq_personal_thresholds from public,anon,authenticated,service_role;
grant select on public.trainingiq_personal_thresholds to authenticated;
grant select,insert,update on public.trainingiq_personal_thresholds to service_role;
create policy personal_threshold_owner on public.trainingiq_personal_thresholds for select to authenticated using ((select auth.uid())=user_id);
