-- Independent source details. No raw payloads, coordinates or changes to existing workouts.
create table public.trainingiq_source_details(
 user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null check(provider in ('strava','intervals_icu')),
 activity_id text not null,
 detail_status text not null check(detail_status in ('complete','partial','unavailable','failed')),
 intervals jsonb not null default '[]'::jsonb check(jsonb_typeof(intervals)='array' and jsonb_array_length(intervals)<=2000),
 points jsonb not null default '[]'::jsonb check(jsonb_typeof(points)='array' and jsonb_array_length(points)<=50000),
 coverage jsonb not null default '{}'::jsonb,
 fetched_at timestamptz not null default now(),
 primary key(user_id,provider,activity_id)
);
alter table public.trainingiq_source_details enable row level security;
revoke all on public.trainingiq_source_details from public,anon,authenticated,service_role;
grant select on public.trainingiq_source_details to authenticated;
grant select,insert,update on public.trainingiq_source_details to service_role;
create policy source_details_owner on public.trainingiq_source_details for select to authenticated using ((select auth.uid())=user_id);

-- Only established provider IDs. Ambiguous canonical identities remain unlinked.
create view public.trainingiq_source_detail_candidates with (security_invoker=true) as
with known as (
 select w.user_id,'strava'::text as provider,w.external_id as activity_id,c.canonical_workout_id,w.date
 from public.workouts w join public.trainingiq_connector_workouts c on c.user_id=w.user_id and c.id=w.id
 where w.source='strava' and w.external_id ~ '^[0-9]{1,24}$'
 union
 select w.user_id,'intervals_icu',coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu')->>'id',c.canonical_workout_id,w.date
 from public.workouts w join public.trainingiq_connector_workouts c on c.user_id=w.user_id and c.id=w.id
 where coalesce(w.raw_payload->'intervalsIcu',w.raw_payload->'intervals_icu')->>'id' ~ '^i[0-9]{1,24}$'
 union
 select a.user_id,a.provider,a.activity_id,a.canonical_workout_id,a.activity_date
 from public.trainingiq_provider_refresh_audit a
 where (a.provider='strava' and a.activity_id ~ '^[0-9]{1,24}$') or (a.provider='intervals_icu' and a.activity_id ~ '^i[0-9]{1,24}$')
), grouped as (
 select user_id,provider,activity_id,max(date) as activity_date,
 count(distinct canonical_workout_id) as candidates,min(canonical_workout_id) as candidate_id
 from known group by user_id,provider,activity_id
)
select g.user_id,g.provider,g.activity_id,g.activity_date,g.candidates,
 case when g.candidates=1 then g.candidate_id end as canonical_workout_id,
 case when g.candidates=1 then c.garmin_activity_id end as garmin_activity_id,
 coalesce(s.status='complete',false) as has_garmin_fit,
 d.detail_status,d.fetched_at
from grouped g left join public.trainingiq_combined_workouts c on c.user_id=g.user_id and g.candidates=1 and c.id=g.candidate_id
left join public.garmin_fit_streams s on s.user_id=g.user_id and s.activity_id=c.garmin_activity_id
left join public.trainingiq_source_details d on d.user_id=g.user_id and d.provider=g.provider and d.activity_id=g.activity_id;
revoke all on public.trainingiq_source_detail_candidates from public,anon,authenticated,service_role;
grant select on public.trainingiq_source_detail_candidates to authenticated,service_role;
alter table public.trainingiq_provider_refresh_jobs drop constraint trainingiq_provider_refresh_jobs_kind_check;
alter table public.trainingiq_provider_refresh_jobs add constraint trainingiq_provider_refresh_jobs_kind_check check(kind in ('refresh','webhook_check','webhook_repair','source_details'));
-- Ticket is single-use, shared concurrency lock with the existing provider scheduler.
create function public.enqueue_trainingiq_source_details() returns uuid
language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid; v_id uuid; v_ticket text;
begin
 select owner_id into strict v_owner from public.garmin_personal_owner;
 perform pg_advisory_xact_lock(52631242);
 update public.trainingiq_provider_refresh_jobs set status='failed',finished_at=now(),ticket_hash='',result='{"status":"expired"}'::jsonb
 where status in ('queued','running') and expires_at<=now();
 if exists(select from public.trainingiq_provider_refresh_jobs where status in ('queued','running') or (kind='source_details' and created_at>now()-interval '30 minutes')) then return null;end if;
 if not exists(select from public.trainingiq_source_detail_candidates c where c.user_id=v_owner and (c.detail_status is null or (c.detail_status in ('failed','partial','unavailable') and c.fetched_at<now()-interval '1 day'))) then return null;end if;
 v_ticket=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.trainingiq_provider_refresh_jobs(user_id,ticket_hash,kind) values(v_owner,encode(extensions.digest(v_ticket,'sha256'),'hex'),'source_details') returning id into v_id;
 perform net.http_post(url:='https://izbhhunefxtygkswwsjl.supabase.co/functions/v1/trainingiq-source-details',headers:='{"Content-Type":"application/json"}'::jsonb,body:=jsonb_build_object('job_id',v_id,'ticket',v_ticket),timeout_milliseconds:=120000);
 return v_id;
end$$;
revoke all on function public.enqueue_trainingiq_source_details() from public,anon,authenticated,service_role;
-- Do not allow the source-details worker to consume tickets for other jobs.
create function public.claim_trainingiq_source_details(p_job_id uuid,p_ticket text)
returns table(user_id uuid) language sql security invoker set search_path=pg_catalog as $$
 update public.trainingiq_provider_refresh_jobs j set status='running',started_at=now(),ticket_hash=''
 where j.id=p_job_id and j.kind='source_details' and j.status='queued' and j.expires_at>now() and length(p_ticket)=64
 and j.ticket_hash=encode(extensions.digest(p_ticket,'sha256'),'hex')
 and exists(select from public.garmin_personal_owner o where o.owner_id=j.user_id)
 returning j.user_id
$$;
revoke all on function public.claim_trainingiq_source_details(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_trainingiq_source_details(uuid,text) to service_role;
