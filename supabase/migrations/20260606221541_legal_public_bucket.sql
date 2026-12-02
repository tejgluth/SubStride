insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'legal-public',
  'legal-public',
  true,
  1048576,
  array['text/html', 'text/markdown', 'text/plain']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types,
  updated_at = now();
