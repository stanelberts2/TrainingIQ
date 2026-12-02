-- Persist the verified subscription ID for callback validation; no credentials in SQL.
alter table public.trainingiq_strava_webhook_audit add column subscription_id text;
alter table public.trainingiq_provider_refresh_jobs drop constraint trainingiq_provider_refresh_jobs_kind_check;
alter table public.trainingiq_provider_refresh_jobs add constraint trainingiq_provider_refresh_jobs_kind_check check(kind in ('refresh','webhook_check','webhook_repair'));
create unique index strava_webhook_event_once on public.strava_webhook_events(subscription_id,owner_id,object_id,aspect_type,event_time) where subscription_id<>'' and owner_id<>'' and object_id<>'';
create function public.enqueue_trainingiq_webhook_repair() returns uuid
language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid; v_id uuid; v_ticket text;
begin
 select owner_id into strict v_owner from public.garmin_personal_owner;
 perform pg_advisory_xact_lock(52631242);
 update public.trainingiq_provider_refresh_jobs set status='failed',finished_at=now(),ticket_hash='',result='{"status":"expired"}'::jsonb
 where status in ('queued','running') and expires_at<=now();
 if not exists(select from public.trainingiq_strava_webhook_audit a where a.user_id=v_owner and a.status='missing') then return null;end if;
 if exists(select from public.trainingiq_provider_refresh_jobs where status in ('queued','running') or (kind='webhook_repair' and created_at>now()-interval '1 day')) then return null;end if;
 v_ticket=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.trainingiq_provider_refresh_jobs(user_id,ticket_hash,kind) values(v_owner,encode(extensions.digest(v_ticket,'sha256'),'hex'),'webhook_repair') returning id into v_id;
 perform net.http_post(url:='https://izbhhunefxtygkswwsjl.supabase.co/functions/v1/trainingiq-provider-refresh',headers:='{"Content-Type":"application/json"}'::jsonb,body:=jsonb_build_object('job_id',v_id,'ticket',v_ticket),timeout_milliseconds:=60000);
 return v_id;
end$$;
revoke all on function public.enqueue_trainingiq_webhook_repair() from public,anon,authenticated,service_role;
