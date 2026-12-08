\set ON_ERROR_STOP on
-- Run only in a disposable database. Auth roles were created by the main test fixture.
do $$ begin
 if not exists (select 1 from pg_roles where rolname='service_role') then
   create role service_role nologin;
 end if;
end $$;
create table public.workouts (
 id text primary key, user_id uuid not null, source text not null, external_id text not null,
 title text, sport text, workout_type text, raw_payload jsonb, updated_at timestamptz,
 notes text, duration_min numeric
);
create table public.trainingiq_provider_activity_snapshot (
 user_id uuid not null, provider text not null, activity_id text not null, title text,
 sport text, fetched_at timestamptz not null, primary key (user_id, provider, activity_id)
);
create table public.workout_logbook_entries (user_id uuid not null, workout_id text not null, note text, training_type text);
create table public.workout_laps (workout_id text, lap_index integer, duration_seconds integer);
grant select, update on public.workouts to service_role;
grant select on public.workout_logbook_entries to service_role;
grant select, insert, update on public.trainingiq_provider_activity_snapshot to service_role;
\ir ../supabase/trainingiq_strava_workout_metadata.sql

do $$
declare
 o constant uuid := '11111111-1111-1111-1111-111111111111';
 other_o constant uuid := '22222222-2222-2222-2222-222222222222';
 orig constant jsonb := '{"strava_activity":{"name":"Afternoon fixture","type":"Workout","sport_type":"Workout","average_heartrate":140},"existing":"keep"}';
begin
 insert into public.workouts values
 ('a',o,'strava','x','Afternoon fixture','strength','workout',orig,'2026-01-01','keep notes',57),
 ('b',other_o,'strava','x','Afternoon fixture','strength','workout',orig,'2026-01-01',null,57),
 ('c',o,'strava','manual','My corrected name','strength','workout',orig,'2026-01-01',null,57),
 ('d',o,'strava','label','Afternoon fixture','strength','workout',orig,'2026-01-01',null,57),
 ('e',o,'strava','explicit','Afternoon fixture','strength','weighttraining',
  jsonb_set(orig,'{strava_activity,sport_type}','"WeightTraining"'),'2026-01-01',null,57),
 ('f',o,'strava','stale','Afternoon fixture','strength','workout',orig,'2026-02-01',null,57),
 ('g',o,'manual','unsourced','Afternoon fixture','strength','workout',orig,'2026-01-01',null,57);
 insert into public.workout_logbook_entries values (o,'a','Keep journal',''),(o,'d','Keep subtype','recovery');
 insert into public.workout_laps values ('a',1,21),('a',2,45);
 insert into public.trainingiq_provider_activity_snapshot values
 (o,'strava','x','Afternoon fixture','Workout','2026-01-02');
 execute 'set local role service_role';
 update public.trainingiq_provider_activity_snapshot
  set title='HYROX fixture',fetched_at='2026-01-03'
  where user_id=o and provider='strava' and activity_id='x';
 insert into public.trainingiq_provider_activity_snapshot values
 (o,'strava','manual','HYROX fixture','Workout','2026-01-03'),
 (o,'strava','label','HYROX fixture','Workout','2026-01-03'),
 (o,'strava','explicit','HYROX fixture','WeightTraining','2026-01-03'),
 (o,'strava','stale','HYROX fixture','Workout','2026-01-03'),
 (o,'strava','unsourced','HYROX fixture','Workout','2026-01-03'),
 (o,'intervals_icu','x','Other provider','Workout','2026-01-03');
 if public.trainingiq_apply_strava_workout_metadata(o,'x') <> 0 then
   raise exception 'repeat same snapshot changed workout';
 end if;
 update public.trainingiq_provider_activity_snapshot set title='Stale update',fetched_at='2026-01-02'
  where user_id=o and provider='strava' and activity_id='x';
 execute 'reset role';
 if not exists (select from public.workouts where id='a' and title='HYROX fixture'
  and sport='hyrox' and workout_type='hyrox' and notes='keep notes' and duration_min=57
  and raw_payload - 'trainingiq_strava_synced_title'=orig) then raise exception 'changed wrong metadata'; end if;
 if (select count(*) from public.workouts)<>7
    or (select sum(duration_seconds) from public.workout_laps where workout_id='a')<>66
    or not exists(select from public.workout_logbook_entries where workout_id='a' and note='Keep journal') then
   raise exception 'one canonical workout, laps and user note must remain';
 end if;
 if (select count(*) from public.workouts where
     (id in ('b','f','g') and title='Afternoon fixture' and sport='strength') or
     (id='c' and title='My corrected name' and sport='strength') or
     (id='d' and title='Afternoon fixture' and sport='strength' and workout_type='workout') or
     (id='e' and title='Afternoon fixture' and sport='strength' and workout_type='weighttraining'))<>6 then
   raise exception 'owner, source, stale snapshot, explicit type or manual override was not preserved';
 end if;
 if has_function_privilege('authenticated','public.trainingiq_apply_strava_workout_metadata(uuid,text)','execute')
 or has_function_privilege('anon','public.trainingiq_apply_strava_workout_metadata(uuid,text)','execute') then
   raise exception 'metadata write helper was exposed';
 end if;
 execute 'set local role service_role';
 update public.trainingiq_provider_activity_snapshot set title='HYROX fixture revised',fetched_at='2026-01-05'
  where user_id=o and provider='strava' and activity_id='x';
 execute 'reset role';
 if not exists (select from public.workouts where id='a' and title='HYROX fixture revised'
  and sport='hyrox' and raw_payload #>> '{strava_activity,name}'='Afternoon fixture') then
   raise exception 'subsequent source rename lost metadata provenance';
 end if;
end $$;
