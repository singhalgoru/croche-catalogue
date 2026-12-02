begin;
create temporary table ccavenue_fixture as
select gen_random_uuid() owner_id, gen_random_uuid() other_id, gen_random_uuid() cart_id,
  gen_random_uuid() request_id, p.id product_id, v.id variant_id, v.available_quantity
from public.products p join public.product_variants v on v.product_id = p.id
where p.published and p.show_price and v.in_stock and v.available_quantity >= 2 limit 1;
grant select on ccavenue_fixture to service_role;
do $$ begin if not exists (select 1 from ccavenue_fixture) then raise exception 'An available product is required.'; end if; end $$;
insert into auth.users(id) select owner_id from ccavenue_fixture union all select other_id from ccavenue_fixture;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
update public.products set minimum_order_quantity = 1 where id = (select product_id from ccavenue_fixture);
update public.product_variants set price = 50 where id = (select variant_id from ccavenue_fixture);
insert into public.carts(id, user_id, delivery_pin_code, delivery_estimate)
select cart_id, owner_id, '110001', '{"itemCount":2,"minCharge":66}'::jsonb from ccavenue_fixture;
insert into public.cart_items(cart_id, product_id, variant_id, product_name, variant_name, image_url, unit_price, quantity)
select cart_id, product_id::text, variant_id::text, 'Fake name', 'Fixture variant', 'https://example.invalid/', 1, 2 from ccavenue_fixture;
do $$
declare f record; prepared jsonb; reused jsonb; rejected boolean;
begin
  if has_function_privilege('authenticated', 'public.prepare_ccavenue_test_checkout(uuid,uuid,uuid,text,text,text)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.ccavenue_test_checkouts', 'SELECT') then
    raise exception 'FAIL: sandbox backend functions or records are exposed to authenticated users.';
  end if;
  select * into f from ccavenue_fixture;
  prepared := public.prepare_ccavenue_test_checkout(f.cart_id, f.owner_id, f.request_id, 'Test Buyer', '+919876543210', 'buyer@example.test');
  if (prepared->>'amount_paise')::bigint <> 17000 or prepared->>'transaction_id' !~ '^T[0-9a-f]{32}$' then
    raise exception 'FAIL: authoritative amount or transaction ID.';
  end if;
  reused := public.prepare_ccavenue_test_checkout(f.cart_id, f.owner_id, f.request_id, 'Test Buyer', '+919876543210', 'buyer@example.test');
  if reused->>'order_id' <> prepared->>'order_id' or reused->>'transaction_id' <> prepared->>'transaction_id' then
    raise exception 'FAIL: duplicate request changed the checkout.';
  end if;
  rejected := false;
  begin perform public.prepare_ccavenue_test_checkout(f.cart_id, f.other_id, gen_random_uuid(), 'Test Buyer', '+919876543210', 'buyer@example.test');
  exception when others then rejected := true; end;
  if not rejected then raise exception 'FAIL: another owner used the cart.'; end if;
  if (select available_quantity from public.product_variants where id = f.variant_id) <> f.available_quantity
    or (select status from public.payment_orders where id = (prepared->>'order_id')::uuid) <> 'checkout_claimed' then
    raise exception 'FAIL: test changed stock or settled a real order.';
  end if;
  raise notice 'PASS: CCAvenue sandbox pricing, ownership, idempotency and inventory.';
end $$;
rollback;
