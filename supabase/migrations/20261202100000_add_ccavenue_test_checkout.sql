create table public.ccavenue_test_checkouts (
  order_id uuid primary key references public.payment_orders(id) on delete cascade,
  transaction_id text not null unique check (transaction_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  email text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  response_status text check (response_status in ('Success', 'Failure', 'Aborted', 'Invalid'))
);
alter table public.ccavenue_test_checkouts enable row level security;
revoke all on public.ccavenue_test_checkouts from public, anon, authenticated;
grant all on public.ccavenue_test_checkouts to service_role;

create function public.prepare_ccavenue_test_checkout(
  target_cart_id uuid, owner_id uuid, request_id uuid, customer_name text, customer_phone text, customer_email text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare target public.payment_orders; checkout public.ccavenue_test_checkouts;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if customer_email is null or char_length(customer_email) > 254
    or customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'A valid email is required.';
  end if;
  target := public.prepare_checkout_payment(target_cart_id, owner_id, request_id, customer_name, customer_phone);
  select * into target from public.payment_orders where id = target.id for update;
  select * into checkout from public.ccavenue_test_checkouts where order_id = target.id;
  if found then
    if checkout.email <> customer_email then raise exception 'This request belongs to a different checkout.'; end if;
  else
    if target.status <> 'creating_checkout' then raise exception 'This checkout belongs to another payment attempt.'; end if;
    update public.payment_orders set status = 'checkout_claimed', updated_at = now() where id = target.id;
    insert into public.ccavenue_test_checkouts(order_id, transaction_id, email)
      values (target.id, 'T' || replace(gen_random_uuid()::text, '-', ''), customer_email)
      returning * into checkout;
  end if;
  if target.expires_at <= now() then raise exception 'Test checkout expired. Start a new test.'; end if;
  return jsonb_build_object('order_id', target.id, 'transaction_id', checkout.transaction_id,
    'amount_paise', target.total_paise, 'reference', target.reference, 'customer_name', target.customer_name,
    'customer_phone', target.customer_contact, 'email', checkout.email);
end;
$$;
revoke all on function public.prepare_ccavenue_test_checkout(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.prepare_ccavenue_test_checkout(uuid,uuid,uuid,text,text,text) to service_role;
