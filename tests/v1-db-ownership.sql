\set ON_ERROR_STOP on
do $$
declare t text;
begin
 foreach t in array array['planned_sessions','knowledge_entries','workout_logbook_entries','training_goals','personal_records'] loop
  if has_table_privilege('anon','public.'||t,'SELECT') or has_table_privilege('authenticated','public.'||t,'TRUNCATE') then
   raise exception 'Unexpected role privilege on %',t;
  end if;
  if not has_table_privilege('authenticated','public.'||t,'INSERT,SELECT,UPDATE,DELETE') then
   raise exception 'Missing CRUD grant on %',t;
  end if;
 end loop;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
insert into public.planned_sessions(user_id,title,session_date,sport,phase,completed_workout_id) values(auth.uid(),'A',current_date,'running','taper','a');
insert into public.workout_logbook_entries(user_id,workout_id,note) values(auth.uid(),'a','A note');
insert into public.knowledge_entries(user_id,title,category,summary) values(auth.uid(),'A knowledge','duurtraining','summary');
insert into public.training_goals(user_id,current_value) values(auth.uid(),58);
insert into public.personal_records(user_id) values(auth.uid());
do $$begin
 begin
  insert into public.planned_sessions(user_id,title,session_date,sport,phase,completed_workout_id) values(auth.uid(),'Cross',current_date,'running','build','b');
  raise exception 'Cross-owner plan link accepted';
 exception when foreign_key_violation then null;end;
 begin
  insert into public.workout_logbook_entries(user_id,workout_id,note) values(auth.uid(),'b','cross');
  raise exception 'Cross-owner logbook link accepted';
 exception when foreign_key_violation then null;end;
 begin
  insert into public.planned_sessions(user_id,title,session_date,sport,phase,completed_workout_id) values(auth.uid(),'Duplicate',current_date,'running','build','a');
  raise exception 'Duplicate workout link accepted';
 exception when unique_violation then null;end;
 begin
  insert into public.knowledge_entries(user_id,title,category,summary) values('22222222-2222-2222-2222-222222222222','Cross','duurtraining','summary');
  raise exception 'Cross-owner insert accepted';
 exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$begin
 if exists(select from public.planned_sessions) or exists(select from public.workout_logbook_entries) or exists(select from public.knowledge_entries) or exists(select from public.training_goals) or exists(select from public.personal_records) then raise exception 'Cross-owner read accepted';end if;
 update public.knowledge_entries set title='cross';
 if found then raise exception 'Cross-owner update accepted';end if;
 delete from public.planned_sessions;
 if found then raise exception 'Cross-owner delete accepted';end if;
end$$;
reset role;
delete from public.workouts where id='a';
do $$begin
 if exists(select from public.workout_logbook_entries where workout_id='a') then raise exception 'Logbook cascade failed';end if;
 if not exists(select from public.planned_sessions where title='A' and completed_workout_id is null and user_id='11111111-1111-1111-1111-111111111111') then raise exception 'Plan must survive workout deletion';end if;
end$$;
