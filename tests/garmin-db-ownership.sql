\set ON_ERROR_STOP on
insert into auth.users values('22222222-2222-2222-2222-222222222222');
do $$begin
 if has_table_privilege('anon','public.garmin_personal_owner','SELECT') or has_table_privilege('authenticated','public.garmin_personal_owner','INSERT') or has_table_privilege('authenticated','public.garmin_personal_owner','UPDATE') or has_table_privilege('authenticated','public.garmin_personal_owner','DELETE') or has_table_privilege('authenticated','public.garmin_personal_owner','TRUNCATE') then raise exception 'Garmin owner grant too broad'; end if;
end$$;
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
do $$begin if (select count(*) from public.garmin_personal_owner)<>1 then raise exception 'Owner cannot read binding';end if;end$$;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
do $$begin if exists(select from public.garmin_personal_owner) then raise exception 'Other account can read owner binding';end if;end$$;
reset role;
