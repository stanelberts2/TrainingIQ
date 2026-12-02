-- Diagnostic only; never delete or replace another callback.
alter table public.trainingiq_provider_refresh_jobs add column kind text not null default 'refresh' check(kind in ('refresh','webhook_check'));
create table public.trainingiq_strava_webhook_audit(
 user_id uuid primary key references auth.users(id) on delete cascade,
 status text not null check(status in ('configured','missing','other_callback','failed','not_configured')),
 subscription_count integer,checked_at timestamptz not null default now()
);
alter table public.trainingiq_strava_webhook_audit enable row level security;
revoke all on public.trainingiq_strava_webhook_audit from public,anon,authenticated,service_role;
grant select on public.trainingiq_strava_webhook_audit to authenticated;
grant select,insert,update on public.trainingiq_strava_webhook_audit to service_role;
create policy strava_webhook_audit_owner on public.trainingiq_strava_webhook_audit for select to authenticated using ((select auth.uid())=user_id);
create function public.enqueue_trainingiq_webhook_check() returns uuid
language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid; v_id uuid; v_ticket text;
begin
 select owner_id into strict v_owner from public.garmin_personal_owner;
 perform pg_advisory_xact_lock(52631242);
 update public.trainingiq_provider_refresh_jobs set status='failed',finished_at=now(),ticket_hash='',result='{"status":"expired"}'::jsonb
 where status in ('queued','running') and expires_at<=now();
 if exists(select from public.trainingiq_provider_refresh_jobs where status in ('queued','running') or (kind='webhook_check' and created_at>now()-interval '1 day')) then return null;end if;
 v_ticket=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.trainingiq_provider_refresh_jobs(user_id,ticket_hash,kind) values(v_owner,encode(extensions.digest(v_ticket,'sha256'),'hex'),'webhook_check') returning id into v_id;
 perform net.http_post(url:='https://izbhhunefxtygkswwsjl.supabase.co/functions/v1/trainingiq-provider-refresh',headers:='{"Content-Type":"application/json"}'::jsonb,body:=jsonb_build_object('job_id',v_id,'ticket',v_ticket),timeout_milliseconds:=45000);
 return v_id;
end$$;
revoke all on function public.enqueue_trainingiq_webhook_check() from public,anon,authenticated,service_role;
