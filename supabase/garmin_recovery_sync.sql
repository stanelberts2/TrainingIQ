-- Garmin personal wellness synchronization; no writes to existing workouts.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create table public.garmin_recovery_batches (
 user_id uuid not null references auth.users(id) on delete cascade,
 source text not null check(source in ('hrv','sleep','bodyBattery','dailySummary','vo2max')),
 start_date date not null, end_date date not null,
 payload jsonb not null, fetched_at timestamptz not null default now(),
 primary key(user_id,source,start_date,end_date),
 check(end_date>=start_date and end_date-start_date<=27)
);
create table public.garmin_recovery_daily (
 user_id uuid not null references auth.users(id) on delete cascade,
 source text not null check(source in ('hrv','sleep','bodyBattery','dailySummary','vo2max')),
 calendar_date date not null, payload jsonb not null,
 fetched_at timestamptz not null default now(),
 primary key(user_id,source,calendar_date)
);
alter table public.garmin_recovery_batches enable row level security;
alter table public.garmin_recovery_daily enable row level security;
revoke all on public.garmin_recovery_batches, public.garmin_recovery_daily from public,anon,authenticated;
grant select on public.garmin_recovery_batches,public.garmin_recovery_daily to authenticated;
grant select,insert,update on public.garmin_recovery_batches,public.garmin_recovery_daily to service_role;
create policy garmin_batches_owner on public.garmin_recovery_batches for select to authenticated using ((select auth.uid())=user_id);
create policy garmin_daily_owner on public.garmin_recovery_daily for select to authenticated using ((select auth.uid())=user_id);
create table public.garmin_sync_jobs (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 start_date date not null,end_date date not null,
 ticket_hash text not null,
 status text not null default 'queued' check(status in ('queued','running','complete','partial','failed')),
 expires_at timestamptz not null default now()+interval '10 minutes',
 created_at timestamptz not null default now(),
 started_at timestamptz,finished_at timestamptz,
 result jsonb,
 check(end_date>=start_date and end_date-start_date<=27)
);
alter table public.garmin_sync_jobs enable row level security;
revoke all on public.garmin_sync_jobs from public,anon,authenticated;
grant select,update on public.garmin_sync_jobs to service_role;
-- Ticket claim is atomic and only available to the backend service role.
create function public.claim_garmin_sync_job(p_job_id uuid,p_ticket text)
returns table(user_id uuid,start_date date,end_date date)
language sql security invoker set search_path=pg_catalog
as $$
 update public.garmin_sync_jobs j
 set status='running',started_at=now(),ticket_hash=''
 where j.id=p_job_id and j.status='queued' and j.expires_at>now()
   and length(p_ticket)=64
   and j.ticket_hash=encode(extensions.digest(p_ticket,'sha256'),'hex')
   and exists(select 1 from public.garmin_personal_owner o where o.owner_id=j.user_id)
 returning j.user_id,j.start_date,j.end_date
$$;
revoke all on function public.claim_garmin_sync_job(uuid,text) from public,anon,authenticated;
grant execute on function public.claim_garmin_sync_job(uuid,text) to service_role;
grant select on public.garmin_personal_owner to service_role;
-- Only postgres (the scheduler / project administrator) may enqueue.
create function public.enqueue_garmin_sync(p_start date,p_end date)
returns uuid language plpgsql security invoker set search_path=pg_catalog
as $$
declare v_owner uuid; v_id uuid; v_ticket text;
begin
 if p_start is null or p_end is null or p_end<p_start or p_end-p_start>27 or p_end>(now() at time zone 'Europe/Amsterdam')::date then
  raise exception 'Invalid Garmin date range';
 end if;
 select owner_id into strict v_owner from public.garmin_personal_owner;
 -- Prevent concurrent pulls and expire stuck jobs.
 perform pg_advisory_xact_lock(52631241);
 update public.garmin_sync_jobs set status='failed',finished_at=now(),ticket_hash='',result='{"status":"expired"}'::jsonb
 where status in ('queued','running') and expires_at<=now();
 if exists(select from public.garmin_sync_jobs where status in ('queued','running')) then return null; end if;
 v_ticket=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.garmin_sync_jobs(user_id,start_date,end_date,ticket_hash)
 values(v_owner,p_start,p_end,encode(extensions.digest(v_ticket,'sha256'),'hex')) returning id into v_id;
 perform net.http_post(
 url:='https://izbhhunefxtygkswwsjl.supabase.co/functions/v1/garmin-recovery-sync',
 headers:='{"Content-Type":"application/json"}'::jsonb,
 body:=jsonb_build_object('job_id',v_id,'ticket',v_ticket),
 timeout_milliseconds:=120000
 );
 return v_id;
end$$;
revoke all on function public.enqueue_garmin_sync(date,date) from public,anon,authenticated,service_role;
-- Daily job is enabled only after a successful real import.
