begin;
create temporary table webhook_fixture as select gen_random_uuid() owner_id;
grant select on webhook_fixture to service_role;
insert into auth.users(id) select owner_id from webhook_fixture;
set local role service_role;
insert into public.gateway_sandbox_attempts(provider, merchant_order_id, owner_id)
select 'phonepe', 'LUVIA_TEST_' || repeat('a', 32), owner_id from webhook_fixture;
insert into public.gateway_sandbox_attempts(provider, merchant_order_id, owner_id)
select 'cashfree', 'CF_TEST_' || repeat('b', 32), owner_id from webhook_fixture;
update public.gateway_sandbox_attempts set webhook_verified = true
where provider = 'phonepe' and merchant_order_id = 'LUVIA_TEST_' || repeat('a', 32);
update public.gateway_sandbox_attempts set webhook_verified = true
where provider = 'phonepe' and merchant_order_id = 'LUVIA_TEST_' || repeat('a', 32);
do $$
begin
  if not (select webhook_verified from public.gateway_sandbox_attempts where provider = 'phonepe')
    or (select webhook_verified from public.gateway_sandbox_attempts where provider = 'cashfree') then
    raise exception 'FAIL: webhook receipt not isolated or idempotent';
  end if;
  begin
    insert into public.gateway_sandbox_attempts(provider, merchant_order_id, owner_id)
    select 'phonepe', 'CF_TEST_' || repeat('c', 32), owner_id from webhook_fixture;
    raise exception 'FAIL: wrong provider order ID accepted';
  exception when check_violation then null; end;
end $$;
reset role;
set local role authenticated;
do $$
begin
  begin
    perform * from public.gateway_sandbox_attempts;
    raise exception 'FAIL: authenticated user can read webhook attempts';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
