alter table public.run_sessions
  add column if not exists ai_summary jsonb check (ai_summary is null or jsonb_typeof(ai_summary) = 'object'),
  add column if not exists ai_summary_generated_at timestamptz,
  add column if not exists ai_summary_source text check (ai_summary_source is null or ai_summary_source in ('local', 'cloud')),
  add column if not exists pod_session_ids text[] not null default '{}';

create index if not exists run_sessions_user_ai_summary_idx
  on public.run_sessions(user_id, ai_summary_generated_at desc nulls last);
