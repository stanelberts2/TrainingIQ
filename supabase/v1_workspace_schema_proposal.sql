-- TrainingIQ V1: additive schema proposal. Apply only after review and tests.
begin;
alter table public.training_goals add column if not exists current_value numeric;
-- Existing goal/PR owner RLS remains intact; restrict grants to browser CRUD.
revoke all on public.training_goals,public.personal_records from anon,authenticated,public;
grant select,insert,update,delete on public.training_goals,public.personal_records to authenticated;
create table if not exists public.planned_sessions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null check(length(trim(title))>0),
 session_date date not null,
 sport text not null check(sport in ('running','cycling','strength','hyrox','other')),
 phase text not null check(phase in ('build','specific','peak','taper','deload','recovery')),
 duration_min numeric check(duration_min>=0),
 distance_km numeric check(distance_km>=0),
 completed_workout_id text,
 notes text not null default '',
 created_at timestamptz not null default now()
);
-- A workout is linked only to a plan owned by the same user (no cross-user FK).
create unique index if not exists workouts_user_id_id_v1 on public.workouts(user_id,id);
alter table public.planned_sessions add constraint planned_sessions_workout_owner_fk
 foreign key(user_id,completed_workout_id) references public.workouts(user_id,id) on delete set null (completed_workout_id);
create unique index if not exists planned_sessions_one_workout on public.planned_sessions(user_id,completed_workout_id) where completed_workout_id is not null;
create index if not exists planned_sessions_user_date on public.planned_sessions(user_id,session_date);
create table if not exists public.knowledge_entries (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null check(length(trim(title))>0),
 category text not null check(category in ('duurtraining','kracht','hyrox','voeding','herstel','overig')),
 source_url text not null default '' check(source_url='' or source_url ~ '^https?://'),
 published_on date,
 summary text not null,
 takeaways text not null default '',
 context_pack text not null default '',
 created_at timestamptz not null default now()
);
create table if not exists public.workout_logbook_entries (
 user_id uuid not null references auth.users(id) on delete cascade,
 workout_id text not null,
 note text not null default '' check(length(note)<=4000),
 training_type text not null default '' check(length(training_type)<=300),
 primary key(user_id,workout_id),
 foreign key(user_id,workout_id) references public.workouts(user_id,id) on delete cascade
);
alter table public.workout_logbook_entries enable row level security;
revoke all on public.workout_logbook_entries from anon,authenticated,public;
grant select,insert,update,delete on public.workout_logbook_entries to authenticated;
create policy workout_logbook_entries_owner on public.workout_logbook_entries for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
alter table public.planned_sessions enable row level security;
alter table public.knowledge_entries enable row level security;
revoke all on public.planned_sessions,public.knowledge_entries from anon,authenticated,public;
grant select,insert,update,delete on public.planned_sessions,public.knowledge_entries to authenticated;
create policy planned_sessions_owner on public.planned_sessions for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy knowledge_entries_owner on public.knowledge_entries for all to authenticated
 using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
commit;
