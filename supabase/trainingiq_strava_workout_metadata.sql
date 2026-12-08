-- Only refresh metadata for an exact, existing Strava workout. Never reimport data.
-- Install does not replay old snapshots or mutate historical workouts.
begin;
create or replace function public.trainingiq_apply_strava_workout_metadata(
  p_owner uuid, p_activity_id text
) returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_title text;
  provider_sport text;
  source_fetched_at timestamptz;
  changed integer;
begin
  select nullif(btrim(s.title), ''), s.sport, s.fetched_at
    into new_title, provider_sport, source_fetched_at
    from public.trainingiq_provider_activity_snapshot s
    where s.user_id = p_owner and s.provider = 'strava' and s.activity_id = p_activity_id;
  if new_title is null or length(new_title) > 500 or source_fetched_at is null then
    return 0;
  end if;
  update public.workouts w
  set title = new_title,
      sport = case when rule.promote then 'hyrox' else w.sport end,
      workout_type = case when rule.promote then 'hyrox' else w.workout_type end,
      raw_payload = jsonb_set(w.raw_payload, '{trainingiq_strava_synced_title}', to_jsonb(new_title), true)
  from public.workouts source_row
  cross join lateral (
    select coalesce(source_row.sport = 'strength' and source_row.workout_type = 'workout'
      and lower(provider_sport) = 'workout'
      and lower(coalesce(nullif(source_row.raw_payload #>> '{strava_activity,sport_type}', ''),
                         source_row.raw_payload #>> '{strava_activity,type}')) = 'workout'
      and new_title ~* '(^|[^[:alnum:]])hyrox([^[:alnum:]]|$)'
      and not exists (
        select 1 from public.workout_logbook_entries l
        where l.user_id = source_row.user_id and l.workout_id = source_row.id
          and nullif(btrim(l.training_type), '') is not null
      ), false) as promote
  ) rule
  where w.id = source_row.id and w.user_id = source_row.user_id
    and w.user_id = p_owner and w.source = 'strava' and w.external_id = p_activity_id
    and w.updated_at <= source_fetched_at
    and w.title = coalesce(w.raw_payload->>'trainingiq_strava_synced_title',
                          w.raw_payload #>> '{strava_activity,name}')
    -- Existing read views infer HYROX from these keywords. Do not feed a
    -- conflicting rename into that inference for protected classifications.
    and (new_title !~* '(\mhyrox\M|\mcompromis(e|ed|ing|sed)\M)'
      or rule.promote or w.sport = 'hyrox')
    and (w.title is distinct from new_title
         or (rule.promote and w.sport = 'strength' and w.workout_type = 'workout'))
    and w.sport is not distinct from source_row.sport
    and w.workout_type is not distinct from source_row.workout_type;
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke all on function public.trainingiq_apply_strava_workout_metadata(uuid,text)
  from public, anon, authenticated;
grant execute on function public.trainingiq_apply_strava_workout_metadata(uuid,text)
  to service_role;

create or replace function public.trainingiq_on_strava_snapshot_title()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.provider <> 'strava' then return new; end if;
  if tg_op = 'UPDATE' then
    if new.fetched_at <= old.fetched_at or new.title is not distinct from old.title then
      return new;
    end if;
  end if;
  perform public.trainingiq_apply_strava_workout_metadata(
    new.user_id, new.activity_id
  );
  return new;
end;
$$;
revoke all on function public.trainingiq_on_strava_snapshot_title() from public, anon, authenticated;
grant execute on function public.trainingiq_on_strava_snapshot_title() to service_role;
drop trigger if exists trainingiq_strava_snapshot_title on public.trainingiq_provider_activity_snapshot;
create trigger trainingiq_strava_snapshot_title
after insert or update of title, fetched_at on public.trainingiq_provider_activity_snapshot
for each row execute function public.trainingiq_on_strava_snapshot_title();
commit;
