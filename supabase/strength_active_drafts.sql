-- Per-account active draft; compare revisions on every update. NULL is a tombstone.
create table public.strength_active_drafts(
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null default gen_random_uuid(),
 draft jsonb check(draft is null or (jsonb_typeof(draft)='object' and octet_length(draft::text)<=1000000)),
 updated_at timestamptz not null default now()
);
alter table public.strength_active_drafts enable row level security;
revoke all on public.strength_active_drafts from public,anon,authenticated;
grant select,insert,update on public.strength_active_drafts to authenticated;
create policy strength_draft_read on public.strength_active_drafts for select to authenticated using ((select auth.uid())=user_id);
create policy strength_draft_insert on public.strength_active_drafts for insert to authenticated with check ((select auth.uid())=user_id);
create policy strength_draft_update on public.strength_active_drafts for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

-- Finalization is atomic: a concurrent edit cannot be overwritten by finishing.
create function public.strength_finish_active_draft(p_expected_revision uuid,p_session_id uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
 uid uuid:=auth.uid();
 d public.strength_active_drafts%rowtype;
 existing public.strength_live_sessions%rowtype;
 ex jsonb; st jsonb; completed int:=0; stamp timestamptz:=now(); kg numeric; reps numeric;
begin
 if uid is null or p_session_id is null or p_expected_revision is null then raise exception 'authentication and revision required'; end if;
 select * into d from public.strength_active_drafts where user_id=uid for update;
 if not found then raise exception 'active draft unavailable'; end if;
 -- Safe retry after network interruption, without clearing a newer draft.
 select * into existing from public.strength_live_sessions where id=p_session_id and user_id=uid;
 if found then return jsonb_build_object('id',existing.id,'finished_at',existing.finished_at,'revision',d.revision,'draft',d.draft);end if;
 if d.revision is distinct from p_expected_revision or d.draft is null or d.draft->>'id' is distinct from p_session_id::text then raise exception 'draft revision changed'; end if;
 if jsonb_typeof(d.draft->'exercises') is distinct from 'array' or jsonb_array_length(d.draft->'exercises')>100 then raise exception 'invalid exercises'; end if;
 for ex in select value from jsonb_array_elements(d.draft->'exercises') loop
  if jsonb_typeof(ex->'sets') is distinct from 'array' or jsonb_array_length(ex->'sets')>500 or coalesce(char_length(ex->>'name'),0) not between 1 and 100 then raise exception 'invalid exercise';end if;
  for st in select value from jsonb_array_elements(ex->'sets') loop
   if st->'done'='true'::jsonb then
    if jsonb_typeof(st->'kg') is distinct from 'number' or jsonb_typeof(st->'reps') is distinct from 'number' then raise exception 'invalid completed set';end if;
    kg:=(st->>'kg')::numeric;reps:=(st->>'reps')::numeric;
    if kg<0 or kg>10000 or reps<1 or reps>1000 or reps<>trunc(reps) then raise exception 'invalid completed set';end if;
    completed:=completed+1;
   end if;
  end loop;
 end loop;
 if completed=0 then raise exception 'no completed sets';end if;
 insert into public.strength_live_sessions(id,user_id,title,started_at,finished_at,exercises)
 values(p_session_id,uid,d.draft->>'title',(d.draft->>'started_at')::timestamptz,stamp,d.draft->'exercises');
 update public.strength_active_drafts set revision=gen_random_uuid(),draft=null,updated_at=stamp where user_id=uid returning * into d;
 return jsonb_build_object('id',p_session_id,'finished_at',stamp,'revision',d.revision,'draft',null);
end$$;
revoke all on function public.strength_finish_active_draft(uuid,uuid) from public,anon,authenticated;
grant execute on function public.strength_finish_active_draft(uuid,uuid) to authenticated;
