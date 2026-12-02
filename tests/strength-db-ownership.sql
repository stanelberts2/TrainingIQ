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
