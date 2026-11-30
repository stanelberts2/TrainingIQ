\set ON_ERROR_STOP on
-- Runs only against disposable CI database after V1 tests.
delete from public.workouts where user_id='22222222-2222-2222-2222-222222222222';
delete from auth.users where id='22222222-2222-2222-2222-222222222222';
create table public.data_sources(user_id uuid not null references auth.users(id), provider text not null);
insert into public.data_sources values('11111111-1111-1111-1111-111111111111','strava');
