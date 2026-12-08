alter table public.gateway_sandbox_attempts
  drop constraint gateway_sandbox_attempts_provider_check,
  drop constraint gateway_sandbox_attempts_check;

alter table public.gateway_sandbox_attempts
  add constraint gateway_sandbox_attempts_provider_check
    check (provider in ('phonepe', 'cashfree', 'easebuzz')),
  add constraint gateway_sandbox_attempts_check
    check ((provider = 'phonepe' and merchant_order_id ~ '^LUVIA_TEST_[0-9a-f]{32}$')
      or (provider = 'cashfree' and merchant_order_id ~ '^CF_TEST_[0-9a-f]{32}$')
      or (provider = 'easebuzz' and merchant_order_id ~ '^EB_TEST_[0-9a-f]{23}$'));
