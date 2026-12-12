create table public.admin_document_assets (
  id uuid primary key,
  folder text not null check (char_length(folder) <= 240
    and folder ~ '^[a-z0-9][a-z0-9_-]{0,59}(/[a-z0-9][a-z0-9_-]{0,59})*$'),
  filename text not null check (char_length(filename) between 1 and 255),
  media_type text not null check (media_type in ('application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  object_key text not null unique,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (object_key = 'private-library/documents/' || folder || '/' || uploaded_by::text || '/' || id::text
    || case media_type when 'application/pdf' then '.pdf' else '.docx' end)
);

create index admin_document_assets_folder_idx on public.admin_document_assets(folder, created_at desc);
alter table public.admin_document_assets enable row level security;
revoke all on public.admin_document_assets from anon, authenticated;
grant select on public.admin_document_assets to authenticated;
grant all on public.admin_document_assets to service_role;
create policy "Admins can inspect document assets" on public.admin_document_assets
  for select to authenticated using (public.is_catalogue_admin());
