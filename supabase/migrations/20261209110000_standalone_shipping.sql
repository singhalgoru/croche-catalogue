create table public.standalone_shipments (
  id uuid primary key,
  reference text not null unique,
  delivery_details jsonb not null,
  items jsonb not null,
  subtotal_paise bigint not null check (subtotal_paise > 0),
  package jsonb not null,
  provider text not null check (provider in ('shiprocket','delhivery','shadowfax','dtdc')),
  dtdc_mode text check (dtdc_mode in ('AIR','SURFACE')),
  commodity_id text,
  quotes jsonb not null default '[]',
  quoted_at timestamptz,
  courier_id bigint,
  courier_name text,
  approved_charge numeric,
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  provider_order_id bigint unique,
  shipment_id bigint unique,
  awb text,
  label_url text,
  operation uuid,
  operation_started_at timestamptz,
  review_required boolean not null default false,
  last_error text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.standalone_shipments enable row level security;
revoke all on public.standalone_shipments from public,anon,authenticated;
grant all on public.standalone_shipments to service_role;

create table public.standalone_shipping_reconciliation (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.standalone_shipments(id),
  actor_id uuid not null references auth.users(id),
  outcome text not null check (outcome in ('not_created','booked')),
  note text not null,
  created_at timestamptz not null default now()
);
alter table public.standalone_shipping_reconciliation enable row level security;
revoke all on public.standalone_shipping_reconciliation from public,anon,authenticated;
grant all on public.standalone_shipping_reconciliation to service_role;

create function public.create_standalone_shipping(p_id uuid,p_address jsonb,p_items jsonb,p_subtotal bigint,
  p_package jsonb,p_provider text,p_mode text,p_commodity text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.standalone_shipments;
begin
  if p_id is null or p_actor is null or p_subtotal <= 0 or p_provider not in ('shiprocket','delhivery','shadowfax','dtdc')
    or jsonb_typeof(p_address) <> 'object' or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items)=0
    or jsonb_typeof(p_package) <> 'object' then raise exception 'Invalid standalone shipment.'; end if;
  insert into public.standalone_shipments(id,reference,delivery_details,items,subtotal_paise,package,provider,dtdc_mode,commodity_id,created_by)
    values(p_id,'LUV-S-'||replace(p_id::text,'-',''),p_address,p_items,p_subtotal,p_package,p_provider,p_mode,p_commodity,p_actor)
    on conflict(id) do nothing;
  select * into s from public.standalone_shipments where id=p_id;
  if s.created_by is distinct from p_actor or s.delivery_details is distinct from p_address or s.items is distinct from p_items
    or s.subtotal_paise is distinct from p_subtotal or s.package is distinct from p_package
    or s.provider is distinct from p_provider or s.dtdc_mode is distinct from p_mode or s.commodity_id is distinct from p_commodity then
    raise exception 'This draft ID already belongs to different shipment details.';
  end if;
  return to_jsonb(s);
end $$;
revoke all on function public.create_standalone_shipping(uuid,jsonb,jsonb,bigint,jsonb,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.create_standalone_shipping(uuid,jsonb,jsonb,bigint,jsonb,text,text,text,uuid) to service_role;

create function public.save_standalone_shipping_quote(p_id uuid,p_quotes jsonb,p_actor uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare s public.standalone_shipments;
begin
  if p_actor is null or jsonb_typeof(p_quotes) <> 'array' then raise exception 'Invalid shipping quote.'; end if;
  select * into s from public.standalone_shipments where id=p_id for update;
  if not found then raise exception 'Standalone shipment not found.'; end if;
  if s.operation is not null or s.review_required or s.shipment_id is not null or s.awb is not null then
    raise exception 'Shipment already exists, is running or needs reconciliation.';
  end if;
  update public.standalone_shipments set quotes=p_quotes,quoted_at=now(),last_error=null,updated_at=now() where id=p_id;
end $$;
revoke all on function public.save_standalone_shipping_quote(uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_standalone_shipping_quote(uuid,jsonb,uuid) to service_role;

create function public.claim_standalone_shipping(p_id uuid,p_operation uuid,p_actor uuid,p_courier_id bigint,p_quoted_at timestamptz)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.standalone_shipments; quote jsonb;
begin
  if p_operation is null or p_actor is null then raise exception 'Shipping approval identity required.'; end if;
  select * into s from public.standalone_shipments where id=p_id for update;
  if not found then raise exception 'Standalone shipment not found.'; end if;
  if s.operation is not null or s.review_required or s.shipment_id is not null or s.awb is not null then
    raise exception 'Shipment already exists, is running or needs reconciliation.';
  end if;
  if s.quoted_at is null or s.quoted_at < now()-interval '15 minutes' then raise exception 'Courier rates expired. Check rates again.'; end if;
  if s.quoted_at is distinct from p_quoted_at then raise exception 'Rates changed. Refresh shipping before approving.'; end if;
  select value into quote from jsonb_array_elements(s.quotes) where (value->>'id')::bigint=p_courier_id;
  if quote is null then raise exception 'Select an available quoted courier.'; end if;
  update public.standalone_shipments set operation=p_operation,operation_started_at=now(),updated_at=now(),
    courier_id=p_courier_id,courier_name=quote->>'name',approved_charge=(quote->>'charge')::numeric,
    approved_at=now(),approved_by=p_actor where id=p_id returning * into s;
  return to_jsonb(s);
end $$;
revoke all on function public.claim_standalone_shipping(uuid,uuid,uuid,bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.claim_standalone_shipping(uuid,uuid,uuid,bigint,timestamptz) to service_role;

create function public.resolve_standalone_shipping(p_id uuid,p_actor uuid,p_outcome text,p_note text,
  p_awb text default null,p_shipment_id bigint default null,p_provider_order_id bigint default null)
returns void language plpgsql security definer set search_path=''
as $$
declare s public.standalone_shipments;
begin
  if p_actor is null or p_outcome not in ('not_created','booked') or length(trim(coalesce(p_note,''))) < 10
    or length(p_note) > 500 then raise exception 'A verified outcome and reconciliation note are required.'; end if;
  select * into s from public.standalone_shipments where id=p_id for update;
  if not found or s.awb is not null or (s.operation is null and not s.review_required) then
    raise exception 'Shipment does not need reconciliation.';
  end if;
  if s.operation is not null and s.operation_started_at > now()-interval '5 minutes' then
    raise exception 'Wait at least five minutes for the operation to finish before reconciliation.';
  end if;
  if p_outcome='booked' and (p_awb is null or p_awb !~ '^[A-Za-z0-9-]{1,100}$'
    or (s.provider='shiprocket' and coalesce(s.shipment_id,p_shipment_id,0) <= 0)
    or (p_shipment_id is not null and s.shipment_id is not null and p_shipment_id<>s.shipment_id)
    or (p_provider_order_id is not null and s.provider_order_id is not null and p_provider_order_id<>s.provider_order_id)) then
    raise exception 'Enter the verified AWB and Shiprocket shipment ID when applicable.';
  end if;
  if p_outcome='not_created' and (p_awb is not null or p_shipment_id is not null or p_provider_order_id is not null) then
    raise exception 'Do not provide shipment identifiers when no shipment exists.';
  end if;
  insert into public.standalone_shipping_reconciliation(shipment_id,actor_id,outcome,note)
    values(p_id,p_actor,p_outcome,trim(p_note));
  update public.standalone_shipments set operation=null,operation_started_at=null,review_required=false,
    awb=case when p_outcome='booked' then p_awb else null end,
    shipment_id=case when p_outcome='booked' then coalesce(s.shipment_id,p_shipment_id) else null end,
    provider_order_id=case when p_outcome='booked' then coalesce(s.provider_order_id,p_provider_order_id) else null end,
    quotes=case when p_outcome='not_created' then '[]'::jsonb else quotes end,
    quoted_at=case when p_outcome='not_created' then null else quoted_at end,
    last_error=null,updated_at=now() where id=p_id;
end $$;
revoke all on function public.resolve_standalone_shipping(uuid,uuid,text,text,text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.resolve_standalone_shipping(uuid,uuid,text,text,text,bigint,bigint) to service_role;
