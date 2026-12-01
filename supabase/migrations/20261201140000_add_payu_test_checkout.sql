-- PayU sandbox checkouts share test-priced order snapshots, never live orders.
create table public.payu_test_checkouts (
  order_id uuid primary key references public.payment_orders(id) on delete cascade,
  transaction_id text not null unique check (transaction_id ~ '^[A-Za-z0-9]{1,25}$'),
  email text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@|]+@[^[:space:]@|]+\.[^[:space:]@|]+$'),
  payment_id text unique,
  verified_at timestamptz,
  check ((payment_id is null) = (verified_at is null))
);
alter table public.payu_test_checkouts enable row level security;
revoke all on public.payu_test_checkouts from public, anon, authenticated;
grant all on public.payu_test_checkouts to service_role;

create function public.prepare_payu_test_checkout(
  target_cart_id uuid, owner_id uuid, request_id uuid, customer_name text, customer_phone text, customer_email text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare target public.payment_orders; checkout public.payu_test_checkouts;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if customer_email is null or char_length(customer_email) > 254
    or customer_email !~ '^[^[:space:]@|]+@[^[:space:]@|]+\.[^[:space:]@|]+$'
    or customer_name like '%|%' then raise exception 'A valid name and email are required.'; end if;
  target := public.prepare_checkout_payment(target_cart_id, owner_id, request_id, customer_name, customer_phone);
  select * into target from public.payment_orders where id = target.id for update;
  select * into checkout from public.payu_test_checkouts where order_id = target.id;
  if found then
    if checkout.email <> customer_email then raise exception 'This request belongs to a different checkout.'; end if;
  else
    if target.status <> 'creating_checkout' then raise exception 'This checkout belongs to another payment attempt.'; end if;
    update public.payment_orders set status = 'checkout_claimed', updated_at = now() where id = target.id;
    insert into public.payu_test_checkouts(order_id, transaction_id, email)
      values (target.id, 'T' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), customer_email)
      returning * into checkout;
  end if;
  if target.expires_at <= now() then raise exception 'Test checkout expired. Start a new test.'; end if;
  return jsonb_build_object('order_id', target.id, 'transaction_id', checkout.transaction_id,
    'amount_paise', target.total_paise, 'reference', target.reference, 'customer_name', target.customer_name,
    'customer_phone', target.customer_contact, 'email', checkout.email, 'verified', checkout.verified_at is not null);
end;
$$;
revoke all on function public.prepare_payu_test_checkout(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.prepare_payu_test_checkout(uuid,uuid,uuid,text,text,text) to service_role;

create function public.verify_payu_test_checkout(target_order_id uuid, owner_id uuid, provider_payment_id text, amount_paise bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare target public.payment_orders; checkout public.payu_test_checkouts;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if exists (select 1 from public.cart_session_blocks where user_id = owner_id) then raise exception 'This cart session has been blocked.'; end if;
  select * into target from public.payment_orders where id = target_order_id and created_by = owner_id and is_test_checkout for update;
  select * into checkout from public.payu_test_checkouts where order_id = target_order_id for update;
  if target.id is null or checkout.order_id is null or target.status <> 'checkout_claimed'
    or provider_payment_id is null or provider_payment_id !~ '^[0-9]{1,40}$'
    or target.total_paise is distinct from amount_paise then raise exception 'Invalid test payment.'; end if;
  if checkout.payment_id is not null and checkout.payment_id <> provider_payment_id then
    raise exception 'A different payment was already verified.';
  end if;
  if checkout.payment_id is null then
    update public.payu_test_checkouts set payment_id = provider_payment_id, verified_at = now() where order_id = target_order_id;
  end if;
end;
$$;
revoke all on function public.verify_payu_test_checkout(uuid,uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.verify_payu_test_checkout(uuid,uuid,text,bigint) to service_role;
