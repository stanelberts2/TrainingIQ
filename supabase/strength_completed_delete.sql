-- Adds one opt-in operation. Applying this migration does not remove any rows.
begin;
create schema trainingiq_internal;
revoke all on schema trainingiq_internal from public, anon, authenticated;
grant usage on schema trainingiq_internal to authenticated;

create function trainingiq_internal.delete_completed_strength(
 p_session_id uuid, p_expected_started_at timestamptz, p_expected_finished_at timestamptz,
 p_expected_title text, p_expected_exercises jsonb, p_expected_garmin_activity_id text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
 caller uuid := auth.uid();
 deleted_id uuid;
begin
 if caller is null then raise insufficient_privilege using message = 'Authentication required'; end if;

 -- One exact owner and primary key. Compare the displayed snapshot atomically;
 -- a concurrent correction or link update cannot be overwritten by a stale click.
 delete from public.strength_live_sessions s
 where s.id = p_session_id and s.user_id = caller
   and s.started_at = p_expected_started_at and s.finished_at = p_expected_finished_at
   and s.title = p_expected_title and s.exercises = p_expected_exercises
   and s.garmin_activity_id is not distinct from p_expected_garmin_activity_id
 returning s.id into deleted_id;
 if deleted_id is null then
  raise serialization_failure using message = 'Strength session changed or is not available';
 end if;
 return deleted_id;
end;
$$;
revoke all on function trainingiq_internal.delete_completed_strength(uuid,timestamptz,timestamptz,text,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function trainingiq_internal.delete_completed_strength(uuid,timestamptz,timestamptz,text,jsonb,text) to authenticated;

create function public.strength_delete_completed_session(
 p_session_id uuid, p_expected_started_at timestamptz, p_expected_finished_at timestamptz,
 p_expected_title text, p_expected_exercises jsonb, p_expected_garmin_activity_id text
) returns uuid
language sql
security invoker
set search_path = ''
as $$
 select trainingiq_internal.delete_completed_strength($1,$2,$3,$4,$5,$6);
$$;
revoke all on function public.strength_delete_completed_session(uuid,timestamptz,timestamptz,text,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.strength_delete_completed_session(uuid,timestamptz,timestamptz,text,jsonb,text) to authenticated;
commit;
