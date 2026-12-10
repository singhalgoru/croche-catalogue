begin;
create temporary table gateway_availability_fixture as
select gen_random_uuid() owner_id, gen_random_uuid() factor_id, gen_random_uuid() session_id;
grant select on gateway_availability_fixture to authenticated;
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
select owner_id,'gateway-'||owner_id||'@example.invalid',now(),false from gateway_availability_fixture;
insert into public.catalogue_admins(user_id) select owner_id from gateway_availability_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,owner_id,'totp','verified',now(),now(),'fixture' from gateway_availability_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,owner_id,factor_id,'aal2',now(),now() from gateway_availability_fixture;
select set_config('request.jwt.claims',(select jsonb_build_object('sub',owner_id,'role','authenticated','aal','aal2',
  'session_id',session_id,'amr',jsonb_build_array(jsonb_build_object('method','totp',
  'timestamp',floor(extract(epoch from now())))))::text from gateway_availability_fixture),true);
set local role authenticated;
do $$
declare rejected boolean;
begin
  perform public.update_gateway_live_availability('razorpay', true);
  perform public.update_gateway_live_availability('cashfree', true);
  perform public.update_live_gateway_settings(true, true);
  perform public.update_gateway_live_availability('razorpay', false);
  if (select live_enabled or not cashfree_live_enabled or gateway_live_availability->'razorpay' <> 'false'::jsonb
    from public.checkout_settings where id) then
    raise exception 'FAIL: locking Razorpay did not disable it independently.';
  end if;
  rejected := false;
  begin perform public.update_live_gateway_settings(true, true);
  exception when check_violation then rejected := true; end;
  if not rejected then raise exception 'FAIL: locked gateway was enabled via the combined RPC.'; end if;
  rejected := false;
  begin perform public.update_live_checkout_enabled(true);
  exception when check_violation then rejected := true; end;
  if not rejected then raise exception 'FAIL: locked gateway was enabled via the legacy RPC.'; end if;
  perform public.update_gateway_live_availability('razorpay', true);
  if (select live_enabled from public.checkout_settings where id) then
    raise exception 'FAIL: unlocking enabled payments.';
  end if;
  perform public.update_live_checkout_enabled(true);
  perform public.update_gateway_live_availability('cashfree', false);
  if (select cashfree_live_enabled or not live_enabled from public.checkout_settings where id) then
    raise exception 'FAIL: locking Cashfree affected another gateway.';
  end if;
  rejected := false;
  begin perform public.update_gateway_live_availability('unknown', true);
  exception when invalid_parameter_value then rejected := true; end;
  if not rejected then raise exception 'FAIL: unknown gateway was accepted.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
set local role authenticated;
do $$
declare rejected boolean := false;
begin
  begin perform public.update_gateway_live_availability('razorpay', true);
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'FAIL: non-admin changed gateway availability.'; end if;
end $$;
reset role;
rollback;
