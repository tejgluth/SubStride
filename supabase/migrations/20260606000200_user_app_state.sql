create table if not exists public.user_app_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  setup jsonb not null default '{}'::jsonb check (jsonb_typeof(setup) = 'object'),
  session_context jsonb not null default '{}'::jsonb check (jsonb_typeof(session_context) = 'object'),
  selected_session_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'set_user_app_state_updated_at'
      and tgrelid = 'public.user_app_state'::regclass
  ) then
    create trigger set_user_app_state_updated_at
    before update on public.user_app_state
    for each row execute function public.set_updated_at();
  end if;
end;
$$;

alter table public.user_app_state enable row level security;

drop policy if exists "user_app_state_select_own" on public.user_app_state;
create policy "user_app_state_select_own" on public.user_app_state for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "user_app_state_insert_own" on public.user_app_state;
create policy "user_app_state_insert_own" on public.user_app_state for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "user_app_state_update_own" on public.user_app_state;
create policy "user_app_state_update_own" on public.user_app_state for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "user_app_state_delete_own" on public.user_app_state;
create policy "user_app_state_delete_own" on public.user_app_state for delete to authenticated
using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.user_app_state to authenticated;
