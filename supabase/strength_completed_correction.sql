-- Owner-scoped, atomic correction of a completed session, independent of active drafts.
-- Apply separately after relational and browser checks; no changes to historical rows on install.
create or replace function public.strength_correct_completed_session(
 p_session_id uuid, p_expected_title text, p_expected_exercises jsonb,
 p_title text, p_exercises jsonb
)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
 uid uuid:=auth.uid();
 corrected public.strength_live_sessions%rowtype;
 ex jsonb; st jsonb; completed int:=0; kg numeric; reps numeric; rpe numeric; rir numeric;
begin
 if uid is null then raise insufficient_privilege using message='authentication required'; end if;
 if p_session_id is null or p_expected_title is null
    or jsonb_typeof(p_expected_exercises) is distinct from 'array' then
  raise invalid_parameter_value using message='missing correction baseline';
 end if;
 if coalesce(char_length(btrim(p_title)),0) not between 1 and 100
    or jsonb_typeof(p_exercises) is distinct from 'array'
    or octet_length(p_exercises::text)>1000000 then
  raise invalid_parameter_value using message='invalid training correction';
 end if;
 if jsonb_array_length(p_exercises)>100 then
  raise invalid_parameter_value using message='too many exercises';
 end if;
 for ex in select value from jsonb_array_elements(p_exercises) loop
  if jsonb_typeof(ex->'sets') is distinct from 'array'
     or jsonb_typeof(ex->'name') is distinct from 'string'
     or coalesce(char_length(btrim(ex->>'name')),0) not between 1 and 100 then
   raise invalid_parameter_value using message='invalid exercise in correction';
  end if;
  if jsonb_array_length(ex->'sets')>500 then
   raise invalid_parameter_value using message='too many sets';
  end if;
  for st in select value from jsonb_array_elements(ex->'sets') loop
   if jsonb_typeof(st) is distinct from 'object' or jsonb_typeof(st->'done') is distinct from 'boolean' then
    raise invalid_parameter_value using message='invalid set in correction';
   end if;
   if st->'done'='true'::jsonb then
    if jsonb_typeof(st->'kg') is distinct from 'number' or jsonb_typeof(st->'reps') is distinct from 'number'
       or coalesce(jsonb_typeof(st->'rpe'),'null') not in ('null','number')
       or coalesce(jsonb_typeof(st->'rir'),'null') not in ('null','number') then
     raise invalid_parameter_value using message='invalid completed-set values';
    end if;
    kg:=(st->>'kg')::numeric;reps:=(st->>'reps')::numeric;
    rpe:=(st->>'rpe')::numeric;rir:=(st->>'rir')::numeric;
    if kg<0 or kg>10000 or reps<1 or reps>1000 or reps<>trunc(reps)
       or (rpe is not null and (rpe<0 or rpe>10))
       or (rir is not null and (rir<0 or rir>100 or rir<>trunc(rir))) then
     raise invalid_parameter_value using message='completed-set value out of range';
    end if;
    completed:=completed+1;
   end if;
  end loop;
 end loop;
 if completed=0 then raise invalid_parameter_value using message='at least one completed set required'; end if;

 update public.strength_live_sessions
 set title=btrim(p_title), exercises=p_exercises
 where id=p_session_id and user_id=uid and title=p_expected_title and exercises=p_expected_exercises
 returning * into corrected;
 if not found then
  -- Same payload can be retried after a response is lost, without overwriting a third version.
  select * into corrected from public.strength_live_sessions
  where id=p_session_id and user_id=uid and title=btrim(p_title) and exercises=p_exercises;
  if not found then raise serialization_failure using message='completed session changed or unavailable'; end if;
 end if;
 return to_jsonb(corrected);
end$$;
revoke all on function public.strength_correct_completed_session(uuid,text,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function public.strength_correct_completed_session(uuid,text,jsonb,text,jsonb) to authenticated;

