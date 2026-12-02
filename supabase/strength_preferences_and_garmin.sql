-- Additive strength preferences and same-owner Garmin linkage.
create table public.strength_log_preferences (
 user_id uuid primary key references auth.users(id) on delete cascade,
 favorites jsonb not null default '[]'::jsonb check (jsonb_typeof(favorites)='array'),
 templates jsonb not null default '[]'::jsonb check (jsonb_typeof(templates)='array')
);
alter table public.strength_log_preferences enable row level security;
revoke all on public.strength_log_preferences from public, anon, authenticated;
grant select,insert,update on public.strength_log_preferences to authenticated;
create policy strength_prefs_read on public.strength_log_preferences for select to authenticated using ((select auth.uid())=user_id);
create policy strength_prefs_insert on public.strength_log_preferences for insert to authenticated with check ((select auth.uid())=user_id);
create policy strength_prefs_update on public.strength_log_preferences for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
alter table public.strength_live_sessions add column garmin_activity_id text;
alter table public.strength_live_sessions add constraint strength_same_owner_garmin foreign key(user_id,garmin_activity_id) references public.garmin_activity_summary(user_id,activity_id) on delete set null (garmin_activity_id);
create unique index strength_garmin_once on public.strength_live_sessions(user_id,garmin_activity_id) where garmin_activity_id is not null;
