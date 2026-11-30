-- Applied to TrainingIQ production 2026-11-30; no data changes.
revoke truncate on all tables in schema public from anon, authenticated, public;
alter function public.set_updated_at() set search_path = pg_catalog;
revoke execute on function public.rls_auto_enable() from anon, authenticated, public;
