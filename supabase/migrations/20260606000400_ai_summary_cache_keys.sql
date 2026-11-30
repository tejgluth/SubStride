alter table public.run_sessions
  add column if not exists ai_summary_request_key text,
  add column if not exists ai_summary_prompt_version text;
