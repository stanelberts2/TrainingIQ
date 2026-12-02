-- TrainingIQ is personal: unauthenticated callers have no data privileges.
-- Keep RLS and service-role grants intact. Browser clients never need provider credentials.
revoke all on all tables in schema public from anon;
revoke all on public.data_sources from authenticated;
grant select(user_id,provider,external_account_id,provider_scope,sync_status,last_sync_at,last_error,provider_profile) on public.data_sources to authenticated;
-- Cleanup backups are server-only. OAuth state is server-managed.
revoke all on public.cleanup_deleted_workouts_20260622,public.cleanup_deleted_workout_laps_20260622,public.cleanup_deleted_workout_segments_20260622,public.oauth_states from authenticated;
create table public.trainingiq_private_run_profile(
 user_id uuid primary key references auth.users(id) on delete cascade,
 test_profile jsonb not null check(jsonb_typeof(test_profile)='object'),
 baseline jsonb not null check(jsonb_typeof(baseline)='object')
);
alter table public.trainingiq_private_run_profile enable row level security;
revoke all on public.trainingiq_private_run_profile from public,anon,authenticated,service_role;
grant select on public.trainingiq_private_run_profile to authenticated;
grant select,insert,update on public.trainingiq_private_run_profile to service_role;
create policy private_run_profile_owner on public.trainingiq_private_run_profile for select to authenticated using ((select auth.uid())=user_id);
