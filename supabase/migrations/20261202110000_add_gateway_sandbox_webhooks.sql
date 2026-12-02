create table public.gateway_sandbox_attempts (
  provider text not null check (provider in ('phonepe', 'cashfree')),
  merchant_order_id text not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  webhook_verified boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (provider, merchant_order_id),
  check ((provider = 'phonepe' and merchant_order_id ~ '^LUVIA_TEST_[0-9a-f]{32}$')
    or (provider = 'cashfree' and merchant_order_id ~ '^CF_TEST_[0-9a-f]{32}$'))
);

alter table public.gateway_sandbox_attempts enable row level security;
revoke all on public.gateway_sandbox_attempts from public, anon, authenticated;
grant select, insert, update on public.gateway_sandbox_attempts to service_role;
