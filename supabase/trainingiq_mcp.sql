-- Independent opaque OAuth tokens: never expose Supabase or Garmin credentials to a client.
create table public.tiq_mcp_clients (
 id uuid primary key default gen_random_uuid(), redirect_uri text not null,
 created_at timestamptz not null default now()
);
create table public.tiq_mcp_requests (
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.tiq_mcp_clients(id) on delete cascade,
 redirect_uri text not null, state text not null, challenge text not null, resource text not null,
 expires_at timestamptz not null default now()+interval '10 minutes',
 status text not null default 'pending' check(status in ('pending','approved','denied','used')),
 owner_id uuid references auth.users(id) on delete cascade, code_hash text unique,
 code_expires_at timestamptz
);
create table public.tiq_mcp_tokens (
 access_hash text primary key, refresh_hash text unique not null, owner_id uuid not null references auth.users(id) on delete cascade,
 client_id uuid not null references public.tiq_mcp_clients(id) on delete cascade, resource text not null,
 access_expires_at timestamptz not null default now()+interval '1 hour',
 refresh_expires_at timestamptz not null default now()+interval '30 days',
 revoked_at timestamptz
);
alter table public.tiq_mcp_clients enable row level security;
alter table public.tiq_mcp_requests enable row level security;
alter table public.tiq_mcp_tokens enable row level security;
revoke all on public.tiq_mcp_clients,public.tiq_mcp_requests,public.tiq_mcp_tokens from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.tiq_mcp_clients,public.tiq_mcp_requests,public.tiq_mcp_tokens to service_role;
-- Bounded dynamic client registration. Redirect validation is also done by the HTTP handler.
create function public.tiq_mcp_register(p_redirect text) returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare v_id uuid;
begin
 if p_redirect is null or p_redirect !~ '^https://chatgpt\.com/connector(_platform_oauth_redirect|/oauth/[a-zA-Z0-9_-]{1,200})$' then return null;end if;
 perform pg_advisory_xact_lock(52631243);
 if (select count(*) from public.tiq_mcp_clients where created_at>now()-interval '1 day')>=30 then return null;end if;
 insert into public.tiq_mcp_clients(redirect_uri) values(p_redirect) returning id into v_id;return v_id;
end$$;
-- Atomic code consumption / refresh rotation; reject replay and client/resource mismatch.
create function public.tiq_mcp_exchange(p_grant text,p_client uuid,p_resource text,p_redirect text,p_challenge text,p_secret_hash text,p_access_hash text,p_refresh_hash text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid;
begin
 perform pg_advisory_xact_lock(52631244);
 if p_grant='authorization_code' then
  update public.tiq_mcp_requests r set status='used',code_hash=null
  where r.client_id=p_client and r.resource=p_resource and r.redirect_uri=p_redirect and r.challenge=p_challenge
  and r.code_hash=p_secret_hash and r.status='approved' and r.code_expires_at>now()
  returning owner_id into v_owner;
 elsif p_grant='refresh_token' then
  update public.tiq_mcp_tokens t set revoked_at=now()
  where t.client_id=p_client and t.resource=p_resource and t.refresh_hash=p_secret_hash and t.revoked_at is null and t.refresh_expires_at>now()
  returning owner_id into v_owner;
 else return false;end if;
 if v_owner is null or not exists(select 1 from public.garmin_personal_owner where owner_id=v_owner) then return false;end if;
 insert into public.tiq_mcp_tokens(access_hash,refresh_hash,owner_id,client_id,resource) values(p_access_hash,p_refresh_hash,v_owner,p_client,p_resource);
 return true;
end$$;
revoke all on function public.tiq_mcp_register(text),public.tiq_mcp_exchange(text,uuid,text,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.tiq_mcp_register(text),public.tiq_mcp_exchange(text,uuid,text,text,text,text,text,text) to service_role;

-- Read-only canonical grouping; original records never deleted or rewritten.
create view public.trainingiq_connector_workouts with (security_invoker=true) as
with base as (
 select w.id,w.user_id,w.source,w.date,w.start_time,w.sport,w.title,w.workout_type,w.duration_min,w.distance_km,w.avg_hr,w.max_hr,w.avg_pace,
 case when w.sport='hyrox' or concat(w.title,' ',w.workout_type) ~* '(\mhyrox\M|\mcompromis(e|ed|ing|sed)\M)' then 'hyrox' else w.sport end as display_sport,
 (select count(*) from public.workout_segments s where s.workout_id=w.id) as segment_count,
 (select count(*) from public.workout_laps l where l.workout_id=w.id) as lap_count
 from public.workouts w
), pairs as (
 select a.id as a_id,b.id as b_id,
 case when a.segment_count<>b.segment_count then case when a.segment_count>b.segment_count then a.id else b.id end
 when a.source='strava' then a.id when b.source='strava' then b.id
 when a.source='garmin' then a.id when b.source='garmin' then b.id
 else a.id end as primary_id
 from base a join base b on a.user_id=b.user_id and a.id<b.id and a.date=b.date and a.start_time=b.start_time
 and a.display_sport=b.display_sport and a.source<>b.source
 where a.source in ('manual','strava','garmin') and b.source in ('manual','strava','garmin')
 and a.start_time<>time '00:00:00' and a.duration_min>0 and b.duration_min>0 and abs(a.duration_min-b.duration_min)<=1
 and a.distance_km>=0 and b.distance_km>=0 and abs(a.distance_km-b.distance_km)<=0.02 and (a.distance_km=0)=(b.distance_km=0)
 and (a.display_sport<>'running' or a.distance_km>0)
 and (select count(*) from base c where c.user_id=a.user_id and c.date=a.date and c.start_time=a.start_time and c.display_sport=a.display_sport and c.source in ('manual','strava','garmin'))=2
)
select b.*,coalesce(p.primary_id,b.id) as canonical_workout_id,coalesce(p.primary_id,b.id)<>b.id as duplicate_candidate
from base b left join pairs p on b.id=p.a_id or b.id=p.b_id;
revoke all on public.trainingiq_connector_workouts from public,anon,authenticated,service_role;
grant select on public.trainingiq_connector_workouts to authenticated,service_role;
grant select on public.garmin_recovery_overview to service_role;

-- Serialize revocation with grant exchange, including refresh token rotation.
create function public.tiq_mcp_revoke(p_owner uuid,p_client uuid,p_token_hash text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare v_owner uuid;
begin
 perform pg_advisory_xact_lock(52631244);
 if p_owner is not null then
  if not exists(select 1 from public.garmin_personal_owner where owner_id=p_owner) then return false;end if;
  update public.tiq_mcp_tokens set revoked_at=now() where owner_id=p_owner and revoked_at is null;
  update public.tiq_mcp_requests set status='denied',code_hash=null where owner_id=p_owner and status='approved';
 else
  select owner_id into v_owner from public.tiq_mcp_tokens where client_id=p_client and (access_hash=p_token_hash or refresh_hash=p_token_hash) limit 1;
  if v_owner is not null then
   update public.tiq_mcp_tokens set revoked_at=now() where owner_id=v_owner and client_id=p_client and revoked_at is null;
   update public.tiq_mcp_requests set status='denied',code_hash=null where owner_id=v_owner and client_id=p_client and status='approved';
  end if;
 end if;
 return true;
end$$;
revoke all on function public.tiq_mcp_revoke(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.tiq_mcp_revoke(uuid,uuid,text) to service_role;
