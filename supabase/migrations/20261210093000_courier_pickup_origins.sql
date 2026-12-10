create table public.courier_pickup_origins (
  id uuid primary key,
  provider text not null check (provider in ('delhivery', 'dtdc')),
  nickname text not null,
  pincode text not null,
  details jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.courier_pickup_origins enable row level security;
revoke all on public.courier_pickup_origins from public, anon, authenticated;
grant all on public.courier_pickup_origins to service_role;

create table public.courier_pickup_registrations (
  id uuid primary key,
  provider text not null check (provider in ('shiprocket', 'delhivery')),
  origin jsonb not null,
  request jsonb not null,
  status text not null check (status in ('pending', 'review', 'confirmed', 'not_created')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  note text,
  resolved_by uuid references auth.users(id),
  resolved_at timestamptz
);
create unique index courier_pickup_registrations_name
  on public.courier_pickup_registrations (provider, lower(origin->>'nickname'))
  where status <> 'not_created';
alter table public.courier_pickup_registrations enable row level security;
revoke all on public.courier_pickup_registrations from public, anon, authenticated;
grant all on public.courier_pickup_registrations to service_role;

create function public.claim_courier_pickup_registration(
  p_id uuid, p_provider text, p_origin jsonb, p_request jsonb, p_actor uuid
) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare claimed uuid;
begin
  insert into public.courier_pickup_registrations (id,provider,origin,request,status,created_by)
    values (p_id,p_provider,p_origin,p_request,'pending',p_actor)
    on conflict do nothing returning id into claimed;
  return claimed is not null;
end;
$$;
revoke all on function public.claim_courier_pickup_registration(uuid,text,jsonb,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.claim_courier_pickup_registration(uuid,text,jsonb,jsonb,uuid) to service_role;

create function public.finish_courier_pickup_registration(
  p_id uuid, p_actor uuid, p_status text, p_note text, p_manual boolean
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare registration public.courier_pickup_registrations;
begin
  select * into registration from public.courier_pickup_registrations where id=p_id for update;
  if not found or registration.status not in ('pending','review')
    or p_status not in ('review','confirmed','not_created')
    or (p_manual and (registration.created_at > now() - interval '5 minutes'
      or p_actor is null or length(trim(coalesce(p_note,''))) < 10)) then
    raise exception 'Pickup registration cannot be resolved.';
  end if;
  if p_status = 'confirmed' and registration.provider = 'delhivery' then
    insert into public.courier_pickup_origins(id,provider,nickname,pincode,details,created_by)
      values (registration.id,registration.provider,registration.origin->>'nickname',
        registration.origin->>'pincode',registration.origin->'details',registration.created_by);
  end if;
  update public.courier_pickup_registrations set status=p_status,note=p_note,
    resolved_by=case when p_manual then p_actor else null end,
    resolved_at=case when p_manual then now() else null end where id=p_id;
end;
$$;
revoke all on function public.finish_courier_pickup_registration(uuid,uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.finish_courier_pickup_registration(uuid,uuid,text,text,boolean) to service_role;
