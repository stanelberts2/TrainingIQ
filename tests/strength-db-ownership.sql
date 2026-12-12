\set ON_ERROR_STOP on
-- Run only against the isolated CI database.
create role service_role nologin;
\ir ../supabase/garmin_activity_summary.sql
\ir ../supabase/strength_live_sessions_proposal.sql
\ir ../supabase/strength_preferences_and_garmin.sql
insert into public.garmin_activity_summary(user_id,activity_id,start_local,activity_type) values ('11111111-1111-1111-1111-111111111111','123',now(),'strength_training'),('22222222-2222-2222-2222-222222222222','456',now(),'strength_training');
do $$begin if has_table_privilege('anon','public.strength_live_sessions','SELECT') or has_table_privilege('anon','public.strength_log_preferences','SELECT') or has_table_privilege('authenticated','public.strength_live_sessions','TRUNCATE') then raise exception 'Excessive privileges'; end if; end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
insert into public.strength_live_sessions(id,user_id,title,started_at,finished_at,exercises,garmin_activity_id) values ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111','Test',now(),now(),'[]','123');
insert into public.strength_log_preferences(user_id,favorites) values ('11111111-1111-1111-1111-111111111111','["Squat"]');
do $$begin
 begin update public.strength_live_sessions set garmin_activity_id='456'; raise exception 'Cross-owner Garmin link accepted'; exception when foreign_key_violation then null; end;
 begin insert into public.strength_live_sessions(id,user_id,title,started_at,finished_at,exercises,garmin_activity_id) values ('44444444-4444-4444-4444-444444444444','11111111-1111-1111-1111-111111111111','Duplicate',now(),now(),'[]','123'); raise exception 'Duplicate Garmin link accepted'; exception when unique_violation then null; end;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$begin
 if exists(select from public.strength_live_sessions) or exists(select from public.strength_log_preferences) then raise exception 'Cross-owner read';end if;
 update public.strength_live_sessions set title='Other';
 if found then raise exception 'Cross-owner update';end if;
 begin insert into public.strength_log_preferences(user_id) values ('11111111-1111-1111-1111-111111111111');raise exception 'Cross-owner preference write';exception when insufficient_privilege then null;end;
end$$;
reset role;

-- Active draft atomic finish and stale revisions (isolated CI only).
\ir ../supabase/strength_active_drafts.sql
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
insert into public.strength_active_drafts(user_id,revision,draft) values(auth.uid(),'55555555-5555-5555-5555-555555555555','{"id":"66666666-6666-6666-6666-666666666666","title":"Draft fixture","started_at":"2026-01-01T10:00:00Z","exercises":[{"name":"Squat","sets":[{"kg":100,"reps":5,"done":true}]}]}');
do $$begin
 begin perform public.strength_finish_active_draft('77777777-7777-7777-7777-777777777777','66666666-6666-6666-6666-666666666666');raise exception 'stale revision accepted';exception when raise_exception then if sqlerrm='stale revision accepted' then raise;end if;end;
 if exists(select from public.strength_live_sessions where id='66666666-6666-6666-6666-666666666666') then raise exception 'stale finish persisted';end if;
end$$;
select public.strength_finish_active_draft('55555555-5555-5555-5555-555555555555','66666666-6666-6666-6666-666666666666');
do $$begin
 if not exists(select from public.strength_live_sessions where id='66666666-6666-6666-6666-666666666666') then raise exception 'finish not persisted';end if;
 if exists(select from public.strength_active_drafts where draft is not null) then raise exception 'finished draft not cleared';end if;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$begin if exists(select from public.strength_active_drafts) then raise exception 'other owner can read draft';end if;end$$;
reset role;

-- Completed correction: original data is compared atomically, and other columns are unaffected.
\ir ../supabase/strength_completed_correction.sql
do $$begin
 if has_function_privilege('anon','public.strength_correct_completed_session(uuid,text,jsonb,text,jsonb)','EXECUTE') then
  raise exception 'anonymous correction access';end if;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
do $$
declare
 sid uuid:='33333333-3333-3333-3333-333333333333';
 before_edit public.strength_live_sessions%rowtype;
 result jsonb;
 revised jsonb:='[{"name":"Squat","sets":[{"kg":105,"reps":5,"done":true,"rpe":8.5,"rir":2}]}]';
begin
 select * into before_edit from public.strength_live_sessions where id=sid;
 result:=public.strength_correct_completed_session(sid,before_edit.title,before_edit.exercises,'Corrected',revised);
 if result->>'title' is distinct from 'Corrected' or result->'exercises' is distinct from revised
 or result->>'garmin_activity_id' is distinct from before_edit.garmin_activity_id
 or (result->>'started_at')::timestamptz is distinct from before_edit.started_at
 or (result->>'finished_at')::timestamptz is distinct from before_edit.finished_at then raise exception 'correction record mismatch'; end if;
 if public.strength_correct_completed_session(sid,before_edit.title,before_edit.exercises,'Corrected',revised) is distinct from result
 then raise exception 'retry did not acknowledge existing identical correction'; end if;
 begin
  perform public.strength_correct_completed_session(sid,before_edit.title,before_edit.exercises,'Stale',revised);
  raise exception 'stale correction accepted';
 exception when serialization_failure then null;end;
 begin
  perform public.strength_correct_completed_session(sid,'Corrected',revised,'Invalid','[{"name":"Squat","sets":[{"kg":105,"reps":5,"done":true,"rir":1.5}]}]');
  raise exception 'invalid value accepted';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.strength_correct_completed_session(sid,'Corrected',revised,'No sets','[]');
  raise exception 'empty correction accepted';
 exception when invalid_parameter_value then null;end;
 if exists(select from public.strength_active_drafts where draft is not null) then raise exception 'correction changed active draft';end if;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$
begin
 begin
  perform public.strength_correct_completed_session('33333333-3333-3333-3333-333333333333','Corrected','[{"name":"Squat","sets":[{"kg":105,"reps":5,"done":true,"rpe":8.5,"rir":2}]}]','Cross-owner','[{"name":"Squat","sets":[{"kg":100,"reps":5,"done":true}]}]');
  raise exception 'cross-owner correction accepted';
 exception when serialization_failure then null;end;
end$$;
reset role;

-- User-confirmed deletion is available only through the exact-snapshot RPC.
\ir ../supabase/strength_completed_delete.sql
do $$begin
 if has_schema_privilege('anon','trainingiq_internal','USAGE')
 or has_function_privilege('anon','public.strength_delete_completed_session(uuid,timestamptz,timestamptz,text,jsonb,text)','EXECUTE')
 or has_function_privilege('anon','trainingiq_internal.delete_completed_strength(uuid,timestamptz,timestamptz,text,jsonb,text)','EXECUTE')
 or not has_function_privilege('authenticated','public.strength_delete_completed_session(uuid,timestamptz,timestamptz,text,jsonb,text)','EXECUTE')
 or has_table_privilege('authenticated','public.strength_live_sessions','DELETE') then
  raise exception 'incorrect delete grants';
 end if;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
do $$
declare
 before_delete public.strength_live_sessions%rowtype;
 procedure_result uuid;
 draft_before jsonb;
begin
 select * into strict before_delete from public.strength_live_sessions where id='33333333-3333-3333-3333-333333333333';
 select to_jsonb(d) into strict draft_before from public.strength_active_drafts d;
 begin
  delete from public.strength_live_sessions where id=before_delete.id;
  raise exception 'direct table delete was allowed';
 exception when insufficient_privilege then null;end;
 begin
  perform public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,'Stale name',before_delete.exercises,before_delete.garmin_activity_id);
  raise exception 'stale title accepted';
 exception when serialization_failure then null;end;
 begin
  perform public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,before_delete.title,'[]',before_delete.garmin_activity_id);
  raise exception 'stale sets accepted';
 exception when serialization_failure then null;end;
 begin
  perform public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,before_delete.title,before_delete.exercises,null);
  raise exception 'stale Garmin link accepted';
 exception when serialization_failure then null;end;
 perform set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
 begin
  perform public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,before_delete.title,before_delete.exercises,before_delete.garmin_activity_id);
  raise exception 'cross-owner deletion accepted';
 exception when serialization_failure then null;end;
 perform set_config('request.jwt.claim.sub','',false);
 begin
  perform public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,before_delete.title,before_delete.exercises,before_delete.garmin_activity_id);
  raise exception 'missing identity accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
 procedure_result:=public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,before_delete.title,before_delete.exercises,before_delete.garmin_activity_id);
 if procedure_result is distinct from before_delete.id then raise exception 'delete receipt mismatch'; end if;
 if exists(select from public.strength_live_sessions where id=before_delete.id)
 or not exists(select from public.strength_live_sessions where id='66666666-6666-6666-6666-666666666666')
 or (select to_jsonb(d) from public.strength_active_drafts d) is distinct from draft_before then
  raise exception 'incorrect finished rows or draft after deletion';
 end if;
 begin
  perform public.strength_delete_completed_session(before_delete.id,before_delete.started_at,before_delete.finished_at,before_delete.title,before_delete.exercises,before_delete.garmin_activity_id);
  raise exception 'repeat deletion wrongly confirmed';
 exception when serialization_failure then null;end;
end$$;
reset role;
do $$begin
 if not exists(select from public.garmin_activity_summary where activity_id='123') then
  raise exception 'linked Garmin activity was removed';
 end if;
end$$;
