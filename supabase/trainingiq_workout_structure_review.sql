-- Read-only source review for a workout, using only existing unique canonical links.
create view public.trainingiq_workout_review_source with (security_invoker=true) as
select c.user_id,c.id as workout_id,g.activity_name as garmin_title,
 case when f.status='complete' then f.laps end as garmin_laps,
 s.description as strava_description
from public.trainingiq_connector_workouts c
left join public.trainingiq_garmin_links l on l.user_id=c.user_id and l.canonical_workout_id=c.canonical_workout_id and l.match_status='matched'
left join public.garmin_activity_summary g on g.user_id=l.user_id and g.activity_id=l.activity_id
left join public.garmin_fit_audit f on f.user_id=g.user_id and f.activity_id=g.activity_id
left join lateral (
 select coalesce(nullif(w.raw_payload->'strava_activity'->>'description',''),nullif(w.raw_payload->'raw'->'strava_activity'->>'description',''),case when w.notes !~* '^ge[iï]mporteerd uit fit' then nullif(w.notes,'') end) as description
 from public.trainingiq_connector_workouts m join public.workouts w on w.user_id=m.user_id and w.id=m.id
 where m.user_id=c.user_id and m.canonical_workout_id=c.canonical_workout_id and w.source='strava'
 order by (m.id=c.id) desc,w.updated_at desc nulls last limit 1
) s on true;
revoke all on public.trainingiq_workout_review_source from public,anon,authenticated,service_role;
grant select on public.trainingiq_workout_review_source to authenticated,service_role;
-- Separate owner-entered station structure; never overwrite raw laps, workouts or notes.
create table public.trainingiq_compromised_structure (
 user_id uuid not null references auth.users(id) on delete cascade,
 workout_id text not null references public.workouts(id) on delete cascade,
 description text not null default '' check(length(description)<=10000),
 blocks jsonb not null default '[]'::jsonb check(jsonb_typeof(blocks)='array' and jsonb_array_length(blocks)<=200 and octet_length(blocks::text)<=100000),
 updated_at timestamptz not null default now(),
 primary key(user_id,workout_id)
);
alter table public.trainingiq_compromised_structure enable row level security;
revoke all on public.trainingiq_compromised_structure from public,anon,authenticated,service_role;
grant select,insert,update on public.trainingiq_compromised_structure to authenticated;
grant select,insert,update on public.trainingiq_compromised_structure to service_role;
create policy compromised_structure_owner_select on public.trainingiq_compromised_structure for select to authenticated using ((select auth.uid())=user_id and exists(select from public.workouts w where w.user_id=(select auth.uid()) and w.id=workout_id));
create policy compromised_structure_owner_insert on public.trainingiq_compromised_structure for insert to authenticated with check ((select auth.uid())=user_id and exists(select from public.workouts w where w.user_id=(select auth.uid()) and w.id=workout_id));
create policy compromised_structure_owner_update on public.trainingiq_compromised_structure for update to authenticated using ((select auth.uid())=user_id and exists(select from public.workouts w where w.user_id=(select auth.uid()) and w.id=workout_id)) with check ((select auth.uid())=user_id and exists(select from public.workouts w where w.user_id=(select auth.uid()) and w.id=workout_id));
