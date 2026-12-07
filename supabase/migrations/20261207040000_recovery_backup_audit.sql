create table public.recovery_backup_audit (
  id bigint generated always as identity primary key,
  entry_count integer not null check (entry_count >= 0),
  created_at timestamptz not null default now()
);
alter table public.recovery_backup_audit enable row level security;
revoke all on public.recovery_backup_audit from public, anon, authenticated;
grant insert, select on public.recovery_backup_audit to service_role;
grant usage, select on sequence public.recovery_backup_audit_id_seq to service_role;
