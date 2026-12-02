-- Independent source refresh jobs, restricted to the configured personal owner.
create table public.trainingiq_provider_refresh_jobs(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'queued' check(status in ('queued','running','complete','partial','failed')),
 ticket_hash text not null,created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '10 minutes',
 started_at timestamptz,finished_at timestamptz,result jsonb
);
alter table public.trainingiq_provider_refresh_jobs enable row level security;
revoke all on public.trainingiq_provider_refresh_jobs from public,anon,authenticated,service_role;
grant select,update on public.trainingiq_provider_refresh_jobs to service_role;
create table public.trainingiq_provider_activity_snapshot(
 user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null check(provider in ('strava','intervals_icu')),activity_id text not null,
 activity_date date not null,start_local text,title text,sport text,
 duration_seconds numeric,distance_m numeric,avg_hr numeric,load numeric,
 fetched_at timestamptz not null default now(),
 primary key(user_id,provider,activity_id)
);
alter table public.trainingiq_provider_activity_snapshot enable row level security;
revoke all on public.trainingiq_provider_activity_snapshot from public,anon,authenticated,service_role;
grant select on public.trainingiq_provider_activity_snapshot to authenticated;
grant select,insert,update on public.trainingiq_provider_activity_snapshot to service_role;
create policy provider_snapshot_owner on public.trainingiq_provider_activity_snapshot for select to authenticated using ((select auth.uid())=user_id);
create table public.trainingiq_provider_refresh_status(
 user_id uuid not null references auth.users(id) on delete cascade,provider text not null check(provider in ('strava','intervals_icu')),
 status text not null check(status in ('complete','partial','failed','not_connected')),
 checked_at timestamptz not null,last_success_at timestamptz,records integer not null default 0,
 primary key(user_id,provider)
);
alter table public.trainingiq_provider_refresh_status enable row level security;
revoke all on public.trainingiq_provider_refresh_status from public,anon,authenticated,service_role;
grant select on public.trainingiq_provider_refresh_status to authenticated;
grant select,insert,update on public.trainingiq_provider_refresh_status to service_role;
create policy provider_refresh_status_owner on public.trainingiq_provider_refresh_status for select to authenticated using ((select auth.uid())=user_id);
create function public.claim_trainingiq_provider_refresh(p_job_id uuid,p_ticket text)
returns table(user_id uuid) language sql security invoker set search_path=pg_catalog as $$
 update public.trainingiq_provider_refresh_jobs j set status='running',started_at=now(),ticket_hash=''
 where j.id=p_job_id and j.status='queued' and j.expires_at>now() and length(p_ticket)=64
 and j.ticket_hash=encode(extensions.digest(p_ticket,'sha256'),'hex')
 and exists(select from public.garmin_personal_owner o where o.owner_id=j.user_id)
 returning j.user_id
$$;
revoke all on function public.claim_trainingiq_provider_refresh(uuid,text) from public,anon,authenticated;
grant execute on function public.claim_trainingiq_provider_refresh(uuid,text) to service_role;
create function public.enqueue_trainingiq_provider_refresh() returns uuid
language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid; v_id uuid; v_ticket text;
begin
 select owner_id into strict v_owner from public.garmin_personal_owner;
 perform pg_advisory_xact_lock(52631242);
 update public.trainingiq_provider_refresh_jobs set status='failed',finished_at=now(),ticket_hash='',result='{"status":"expired"}'::jsonb
 where status in ('queued','running') and expires_at<=now();
 if exists(select from public.trainingiq_provider_refresh_jobs where status in ('queued','running') or created_at>now()-interval '2 hours') then return null;end if;
 v_ticket=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.trainingiq_provider_refresh_jobs(user_id,ticket_hash) values(v_owner,encode(extensions.digest(v_ticket,'sha256'),'hex')) returning id into v_id;
 perform net.http_post(url:='https://izbhhunefxtygkswwsjl.supabase.co/functions/v1/trainingiq-provider-refresh',headers:='{"Content-Type":"application/json"}'::jsonb,body:=jsonb_build_object('job_id',v_id,'ticket',v_ticket),timeout_milliseconds:=120000);
 return v_id;
end$$;
revoke all on function public.enqueue_trainingiq_provider_refresh() from public,anon,authenticated,service_role;
-- Conservative source identity linkage: unique canonical group by known provider ID only.
create view public.trainingiq_provider_refresh_audit with (security_invoker=true) as
with keys as (
 select w.user_id,c.canonical_workout_id,'strava'::text as provider,w.external_id as activity_id
 from public.workouts w join public.trainingiq_connector_workouts c on c.user_id=w.user_id and c.id=w.id
 where w.source='strava' and w.external_id is not null
 union
 select w.user_id,c.canonical_workout_id,'intervals_icu',coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu')->>'id'
 from public.workouts w join public.trainingiq_connector_workouts c on c.user_id=w.user_id and c.id=w.id
 where coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu')->>'id' is not null
), grouped as (
 select user_id,provider,activity_id,count(distinct canonical_workout_id) as candidates,min(canonical_workout_id) as candidate_id from keys group by user_id,provider,activity_id
)
select s.*,coalesce(k.candidates,0) as candidates,
 case when k.candidates=1 then k.candidate_id end as canonical_workout_id,
 case when k.candidates=1 then 'matched_id' when k.candidates>1 then 'ambiguous' else 'unlinked' end as match_status
from public.trainingiq_provider_activity_snapshot s left join grouped k on k.user_id=s.user_id and k.provider=s.provider and k.activity_id=s.activity_id;
revoke all on public.trainingiq_provider_refresh_audit from public,anon,authenticated,service_role;
grant select on public.trainingiq_provider_refresh_audit to authenticated,service_role;
