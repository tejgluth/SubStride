alter function public.set_updated_at() set search_path = pg_catalog, public;

revoke all on function public.rls_auto_enable() from public, anon, authenticated;
