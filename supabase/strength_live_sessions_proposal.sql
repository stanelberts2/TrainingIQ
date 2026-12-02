-- Proposal only; apply after isolated ownership and API tests.
create table public.strength_live_sessions (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null check (char_length(title) between 1 and 100),
 started_at timestamptz not null,
 finished_at timestamptz not null check (finished_at>=started_at),
 exercises jsonb not null check (jsonb_typeof(exercises)='array')
);
alter table public.strength_live_sessions enable row level security;
revoke all on public.strength_live_sessions from public, anon, authenticated;
grant select,insert,update on public.strength_live_sessions to authenticated;
create policy strength_read on public.strength_live_sessions for select to authenticated using ((select auth.uid())=user_id);
create policy strength_insert on public.strength_live_sessions for insert to authenticated with check ((select auth.uid())=user_id);
create policy strength_update on public.strength_live_sessions for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create index strength_live_sessions_owner_date on public.strength_live_sessions(user_id,finished_at desc);
