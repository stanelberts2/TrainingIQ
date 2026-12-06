\set ON_ERROR_STOP on
-- Run on the disposable CI database before the ordinary schema fixture.
begin;
create table public.garmin_personal_owner(owner_id uuid not null);
create table public.garmin_sync_jobs(id uuid primary key default gen_random_uuid(),user_id uuid not null,
 status text not null,created_at timestamptz not null default now(),finished_at timestamptz,result jsonb);
create table public.garmin_activity_summary(user_id uuid not null,activity_id bigint not null);
create table public.garmin_fit_streams(user_id uuid not null,activity_id bigint not null,status text not null,fetched_at timestamptz not null);
-- Inert stand-in: verify the date range and record dispatches; no HTTP extensions.
create function public.enqueue_garmin_sync(p_start date,p_end date)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
 if p_end<>(now() at time zone 'Europe/Amsterdam')::date or p_start<>p_end-2 then
  raise exception 'Unexpected Garmin date range';
 end if;
 insert into public.garmin_sync_jobs(user_id,status)
 select owner_id,'queued' from public.garmin_personal_owner returning id into strict v_id;
 return v_id;
end$$;
\ir ../supabase/garmin_fit_backfill_token_retry.sql

do $$
declare
 o constant uuid := '11111111-1111-1111-1111-111111111111';
 other_o constant uuid := '22222222-2222-2222-2222-222222222222';
 valid constant jsonb := '{"status":"token_rejected","httpStatus":500,"sources":[]}';
 v_partial constant jsonb := '{"activity_audit":{"status":"partial","fit_status":"complete"}}';
 failed_id uuid;
 dispatched uuid;
 sample jsonb;
 safe_time timestamptz := now()-interval '31 minutes';
 midnight timestamptz := ((now() at time zone 'Europe/Amsterdam')::date)::timestamp at time zone 'Europe/Amsterdam';
begin
 insert into public.garmin_personal_owner values(o);
 insert into public.garmin_activity_summary values(o,100);
 for sample in select value from jsonb_array_elements('[
  {"status":"token_rejected","httpStatus":401,"sources":[]},
  {"status":"token_rejected","httpStatus":403,"sources":[]},
  {"status":"token_rejected","httpStatus":429,"sources":[]},
  {"status":"token_rejected","httpStatus":499,"sources":[]},
  {"status":"token_rejected","httpStatus":600,"sources":[]},
  {"status":"token_rejected","httpStatus":"500","sources":[]},
  {"status":"token_rejected","httpStatus":500},
  {"status":"token_rejected","httpStatus":500,"sources":[],"activity_audit":{"status":"failed"}},
  {"status":"network_error","httpStatus":503,"sources":[]},
  {"status":"failed","httpStatus":503,"sources":[]},
  null
 ]'::jsonb) loop
  delete from public.garmin_sync_jobs;
  insert into public.garmin_sync_jobs(user_id,status,created_at,finished_at,result)
  values(o,'failed',safe_time,safe_time,sample);
  if public.enqueue_garmin_fit_backfill() is not null then
   raise exception 'unexpected retry for denied synthetic result: %',sample;
  end if;
 end loop;
 delete from public.garmin_sync_jobs;
 insert into public.garmin_sync_jobs(user_id,status,created_at,finished_at,result)
 values(o,'failed',midnight-interval '1 minute',midnight-interval '1 minute',valid);
 if public.enqueue_garmin_fit_backfill() is not null then raise exception 'retried yesterday'; end if;
 update public.garmin_sync_jobs set created_at=now()-interval '31 minutes',finished_at=now()-interval '5 minutes';
 if public.enqueue_garmin_fit_backfill() is not null then raise exception 'retried inside cooldown'; end if;

 -- At Amsterdam midnight there cannot yet be a same-day 30-minute-old job.
 -- The cron never runs in that window. All other gates are still checked.
 if safe_time-interval '2 minutes'>=midnight then
  delete from public.garmin_sync_jobs;
  insert into public.garmin_sync_jobs(user_id,status,created_at,finished_at,result)
  values(o,'failed',safe_time,safe_time,valid) returning id into failed_id;
  insert into public.garmin_sync_jobs(user_id,status,created_at,finished_at,result)
  values(other_o,'failed',safe_time,safe_time,valid);
  insert into public.garmin_fit_streams values(o,100,'complete',now());
  if public.enqueue_garmin_fit_backfill() is not null then raise exception 'retried with no pending FIT'; end if;
  delete from public.garmin_fit_streams;
  dispatched := public.enqueue_garmin_fit_backfill();
  if dispatched is null then raise exception 'first token 500 retry was blocked'; end if;
  if public.enqueue_garmin_fit_backfill() is not null then raise exception 'retried while queued'; end if;
  update public.garmin_sync_jobs set status='failed',created_at=safe_time,finished_at=safe_time,
   result=jsonb_set(valid,'{httpStatus}','503') where id=dispatched;
  update public.garmin_sync_jobs set created_at=safe_time-interval '1 minute' where id=failed_id;
  if public.enqueue_garmin_fit_backfill() is not null then raise exception 'allowed second same-day token retry'; end if;
  update public.garmin_sync_jobs set status='partial',result=v_partial where id=dispatched;
  if public.enqueue_garmin_fit_backfill() is null then raise exception 'blocked ordinary dispatch after successful retry'; end if;
  delete from public.garmin_sync_jobs where user_id=o;
  insert into public.garmin_sync_jobs(user_id,status,created_at,finished_at,result)
  values(o,'failed',safe_time,safe_time,jsonb_set(valid,'{httpStatus}','599'));
  if public.enqueue_garmin_fit_backfill() is null then raise exception 'blocked numeric token 599'; end if;
 end if;

 delete from public.garmin_sync_jobs;
 insert into public.garmin_sync_jobs(user_id,status,created_at,finished_at,result)
 values(o,'partial',safe_time,safe_time,jsonb_set(v_partial,'{activity_audit,fit_status}','"rate_or_auth_limit"'));
 if public.enqueue_garmin_fit_backfill() is not null then raise exception 'ignored existing FIT auth or rate guard'; end if;
 update public.garmin_sync_jobs set result=v_partial;
 if public.enqueue_garmin_fit_backfill() is null then raise exception 'blocked ordinary partial job'; end if;
 raise notice 'Garmin FIT retry policy passed on synthetic, network-free fixtures';
end$$;
rollback;
