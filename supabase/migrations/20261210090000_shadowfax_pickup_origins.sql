create table public.shadowfax_pickup_origins (
  id uuid primary key,
  nickname text not null,
  name text not null,
  contact text not null,
  address_line_1 text not null,
  city text not null,
  pincode text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.shadowfax_pickup_origins enable row level security;
revoke all on public.shadowfax_pickup_origins from public, anon, authenticated;
grant all on public.shadowfax_pickup_origins to service_role;
