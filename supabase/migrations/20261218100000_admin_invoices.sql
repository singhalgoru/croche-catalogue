create table public.invoice_seller_settings (
  id boolean primary key default true check (id),
  name text not null check (length(btrim(name)) between 1 and 150),
  address text not null check (length(btrim(address)) between 1 and 1000)
);

create table public.invoice_orders (
  id uuid primary key default gen_random_uuid(),
  online_order_id uuid unique references public.payment_orders(id) on delete restrict,
  details jsonb not null,
  total_paise bigint not null check (total_paise > 0),
  created_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key,
  number bigint generated always as identity unique,
  order_id uuid not null references public.invoice_orders(id) on delete restrict,
  kind text not null check (kind in ('advance', 'final')),
  amount_paise bigint not null check (amount_paise >= 0),
  previous_advance_paise bigint not null check (previous_advance_paise >= 0),
  seller jsonb not null,
  payment jsonb not null,
  created_at timestamptz not null default now()
);
create unique index invoices_one_final_per_order on public.invoices(order_id) where kind = 'final';
create index invoices_order_id_idx on public.invoices(order_id, created_at);

alter table public.invoice_seller_settings enable row level security;
alter table public.invoice_orders enable row level security;
alter table public.invoices enable row level security;
revoke all on public.invoice_seller_settings, public.invoice_orders, public.invoices from public, anon, authenticated;
grant select, insert, update on public.invoice_seller_settings to authenticated;
grant select on public.invoice_orders, public.invoices to authenticated;
grant all on public.invoice_seller_settings, public.invoice_orders, public.invoices to service_role;
create policy invoice_seller_admin on public.invoice_seller_settings for all to authenticated
  using (public.is_catalogue_admin()) with check (public.is_catalogue_admin());
create policy invoice_orders_admin on public.invoice_orders for select to authenticated using (public.is_catalogue_admin());
create policy invoices_admin on public.invoices for select to authenticated using (public.is_catalogue_admin());

create function public.create_invoice_order(p_id uuid, p_online_order_id uuid, p_details jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_line jsonb;
  v_total bigint := 0;
  v_subtotal bigint := 0;
  v_shipping bigint;
  v_discount bigint;
  v_online public.payment_orders%rowtype;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if p_id is null or p_details is null or jsonb_typeof(p_details) <> 'object'
    or length(btrim(coalesce(p_details->>'customerName', ''))) not between 1 and 150
    or length(btrim(coalesce(p_details->>'billingAddress', ''))) not between 1 and 1000
    or length(btrim(coalesce(p_details->>'shippingAddress', ''))) not between 1 and 1000
    or length(coalesce(p_details->>'reference', '')) > 150
    or length(coalesce(p_details->>'orderDate', '')) <> 10
    or jsonb_typeof(p_details->'items') is distinct from 'array'
    or jsonb_array_length(p_details->'items') not between 1 and 100 then
    raise exception 'Enter the customer, addresses, order date and product lines.';
  end if;
  perform (p_details->>'orderDate')::date;
  if exists (select 1 from public.invoice_orders where id = p_id) then
    if exists (select 1 from public.invoice_orders where id = p_id
      and online_order_id is not distinct from p_online_order_id and details = p_details) then return p_id; end if;
    raise exception 'This request was already saved with different details. Refresh orders.';
  end if;
  for v_line in select value from jsonb_array_elements(p_details->'items') loop
    if length(btrim(coalesce(v_line->>'description', ''))) not between 1 and 300
      or coalesce(v_line->>'quantity', '') !~ '^[0-9]{1,6}$'
      or coalesce(v_line->>'unitPaise', '') !~ '^[0-9]{1,9}$' then
      raise exception 'Invalid invoice product line.';
    end if;
    if (v_line->>'quantity')::bigint < 1 or (v_line->>'unitPaise')::bigint < 1 then
      raise exception 'Product quantity and price must be positive.';
    end if;
    v_subtotal := v_subtotal + (v_line->>'quantity')::bigint * (v_line->>'unitPaise')::bigint;
  end loop;
  if coalesce(p_details->>'shippingPaise', '') !~ '^[0-9]{1,9}$'
    or coalesce(p_details->>'discountPaise', '') !~ '^[0-9]{1,9}$' then
    raise exception 'Invalid shipping or discount amount.';
  end if;
  v_shipping := (p_details->>'shippingPaise')::bigint;
  v_discount := (p_details->>'discountPaise')::bigint;
  v_total := v_subtotal + v_shipping - v_discount;
  if v_total <= 0 or v_total > 100000000000 then raise exception 'Invalid order total.'; end if;

  if p_online_order_id is not null then
    select * into v_online from public.payment_orders where id = p_online_order_id and is_live_checkout and status = 'paid';
    if not found then raise exception 'Select a paid live online order.'; end if;
    if v_total <> v_online.total_paise or v_shipping <> v_online.shipping_paise
      or v_discount <> v_online.discount_paise or p_details->>'reference' is distinct from v_online.reference
      or (p_details->>'orderDate')::date <> (v_online.created_at at time zone 'Asia/Kolkata')::date
      or (select jsonb_agg(jsonb_build_array(value->>'description', (value->>'quantity')::bigint,
          (value->>'unitPaise')::bigint) order by value->>'description', (value->>'quantity')::bigint,
          (value->>'unitPaise')::bigint) from jsonb_array_elements(p_details->'items'))
        is distinct from
        (select jsonb_agg(jsonb_build_array(i.product_name || case when i.variant_name <> '' then ' (' || i.variant_name || ')' else '' end,
          i.quantity, i.unit_price_paise) order by i.product_name || case when i.variant_name <> '' then ' (' || i.variant_name || ')' else '' end,
          i.quantity, i.unit_price_paise) from public.payment_order_items i where i.order_id = p_online_order_id) then
      raise exception 'Online invoice items or amounts do not match the paid order.';
    end if;
    if exists (select 1 from public.invoice_orders where online_order_id = p_online_order_id) then
      raise exception 'This online order already has an invoice record.';
    end if;
  end if;
  insert into public.invoice_orders(id, online_order_id, details, total_paise)
    values (p_id, p_online_order_id, p_details, v_total) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_invoice_order(uuid, uuid, jsonb) from public, anon;
grant execute on function public.create_invoice_order(uuid, uuid, jsonb) to authenticated;

create function public.issue_invoice(p_id uuid, p_order_id uuid, p_kind text, p_amount_paise bigint, p_payment jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.invoice_orders%rowtype;
  v_seller public.invoice_seller_settings%rowtype;
  v_advance bigint;
  v_online public.payment_orders%rowtype;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if p_id is null or p_kind not in ('advance', 'final') or p_kind is null then raise exception 'Invalid invoice request.'; end if;
  select * into v_order from public.invoice_orders where id = p_order_id for update;
  if not found then raise exception 'Invoice order not found.'; end if;
  if v_order.online_order_id is not null then
    select * into v_online from public.payment_orders where id = v_order.online_order_id and status = 'paid' and is_live_checkout;
    if not found then raise exception 'The online order is no longer marked paid.'; end if;
    p_payment := jsonb_build_object(
      'method', coalesce(v_online.checkout_provider, ''),
      'reference', coalesce(case v_online.checkout_provider
        when 'cashfree' then v_online.cashfree_payment_id when 'razorpay' then v_online.razorpay_payment_id
        when 'easebuzz' then v_online.easebuzz_payment_id when 'ccavenue' then v_online.ccavenue_payment_id end, ''),
      'date', to_char(v_online.paid_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')
    );
  end if;
  if exists (select 1 from public.invoices where id = p_id) then
    if exists (select 1 from public.invoices where id = p_id and order_id = p_order_id and kind = p_kind
      and (p_kind = 'final' or amount_paise = p_amount_paise) and payment = p_payment) then return p_id; end if;
    raise exception 'This request was already issued with different details. Refresh invoice history.';
  end if;
  if exists (select 1 from public.invoices where order_id = p_order_id and kind = 'final') then
    raise exception 'A final invoice has already been issued for this order.';
  end if;
  select * into v_seller from public.invoice_seller_settings where id;
  if not found then raise exception 'Save your seller name and address before issuing invoices.'; end if;
  if p_payment is null or jsonb_typeof(p_payment) <> 'object' or length(coalesce(p_payment->>'method', '')) > 150
    or length(coalesce(p_payment->>'reference', '')) > 150
    or length(coalesce(p_payment->>'date', '')) > 30 then raise exception 'Invalid payment details.'; end if;
  select coalesce(sum(amount_paise), 0) into v_advance from public.invoices
    where order_id = p_order_id and kind = 'advance';
  if p_kind = 'advance' then
    if v_order.online_order_id is not null then raise exception 'Online paid orders do not need advance receipts.'; end if;
    if p_amount_paise is null or p_amount_paise <= 0 or p_amount_paise > v_order.total_paise - v_advance then
      raise exception 'Advance must be positive and cannot exceed the remaining balance.';
    end if;
    if length(btrim(coalesce(p_payment->>'method', ''))) = 0 or length(btrim(coalesce(p_payment->>'date', ''))) = 0 then
      raise exception 'Enter the received payment method and date.';
    end if;
    if (p_payment->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or (p_payment->>'date')::date > (now() at time zone 'Asia/Kolkata')::date then
      raise exception 'Enter a valid payment date that is not in the future.';
    end if;
  else
    p_amount_paise := v_order.total_paise - v_advance;
  end if;
  insert into public.invoices(id, order_id, kind, amount_paise, previous_advance_paise, seller, payment)
  values (p_id, p_order_id, p_kind, p_amount_paise, v_advance,
    jsonb_build_object('name', v_seller.name, 'address', v_seller.address), p_payment);
  return p_id;
end;
$$;
revoke all on function public.issue_invoice(uuid, uuid, text, bigint, jsonb) from public, anon;
grant execute on function public.issue_invoice(uuid, uuid, text, bigint, jsonb) to authenticated;
