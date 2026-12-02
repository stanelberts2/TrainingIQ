-- Do not issue OAuth credentials until the dedicated HTTPS issuer is owned and verified.
create table public.tiq_mcp_config(singleton boolean primary key default true check(singleton), issuance_enabled boolean not null default false);
alter table public.tiq_mcp_config enable row level security;
revoke all on public.tiq_mcp_config from public,anon,authenticated,service_role;
grant select on public.tiq_mcp_config to service_role;
insert into public.tiq_mcp_config(singleton,issuance_enabled) values(true,false);
