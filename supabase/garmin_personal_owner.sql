-- Personal Garmin key is shared at the project level, so pin it to the existing owner.
-- Deliberately fail if the project is no longer a one-account project.
begin;
do $$begin
 if (select count(*) from auth.users)<>1 or
    (select count(distinct user_id) from public.data_sources where provider='strava')<>1 or
    not exists(select 1 from auth.users u join public.data_sources d on d.user_id=u.id where d.provider='strava')
 then raise exception 'Personal Garmin owner is not unambiguous'; end if;
end$$;
create table public.garmin_personal_owner (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  singleton boolean not null default true unique check(singleton)
);
alter table public.garmin_personal_owner enable row level security;
revoke all on public.garmin_personal_owner from public,anon,authenticated;
grant select on public.garmin_personal_owner to authenticated;
create policy garmin_personal_owner_read on public.garmin_personal_owner
 for select to authenticated using ((select auth.uid())=owner_id);
insert into public.garmin_personal_owner(owner_id)
 select distinct user_id from public.data_sources where provider='strava';
commit;
