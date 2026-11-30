\set ON_ERROR_STOP on
create role authenticated nologin;
create role anon nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated,anon;
create table public.workouts(id text primary key,user_id uuid not null references auth.users(id));
create table public.training_goals(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id));
create table public.personal_records(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id));
alter table public.training_goals enable row level security;
alter table public.personal_records enable row level security;
create policy goal_owner on public.training_goals for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy record_owner on public.personal_records for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
-- Simulate Supabase's broad default role grants.
alter default privileges in schema public grant all on tables to authenticated,anon;
grant all on public.training_goals,public.personal_records to authenticated,anon;
insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222');
insert into public.workouts values ('a','11111111-1111-1111-1111-111111111111'),('b','22222222-2222-2222-2222-222222222222');
