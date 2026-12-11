begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temporary table ccavenue_live_fixture as
select gen_random_uuid() owner_id, gen_random_uuid() other_id, gen_random_uuid() cart_id,
  gen_random_uuid() other_cart_id, gen_random_uuid() request_id, p.id product_id, v.id variant_id
from public.products p join public.product_variants v on v.product_id=p.id limit 1;
do $$ begin
  if not exists (select 1 from ccavenue_live_fixture) then raise exception 'An available product is required.'; end if;
end $$;
grant select on ccavenue_live_fixture to authenticated, service_role;
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
select owner_id,'ccavenue-live-'||owner_id||'@example.invalid',now(),false from ccavenue_live_fixture
union all select other_id,'ccavenue-live-'||other_id||'@example.invalid',now(),false from ccavenue_live_fixture;
create temporary table ccavenue_live_admin_session as select gen_random_uuid() factor_id, gen_random_uuid() session_id;
grant select on ccavenue_live_admin_session to authenticated;
insert into public.catalogue_admins(user_id) select other_id from ccavenue_live_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,other_id,'totp','verified',now(),now(),'fixture' from ccavenue_live_admin_session, ccavenue_live_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,other_id,factor_id,'aal2',now(),now() from ccavenue_live_admin_session, ccavenue_live_fixture;
select set_config('request.jwt.claims',(select jsonb_build_object('sub',other_id,'role','authenticated','aal','aal2',
  'session_id',session_id,'amr',jsonb_build_array(jsonb_build_object('method','totp',
  'timestamp',floor(extract(epoch from now())))))::text from ccavenue_live_admin_session, ccavenue_live_fixture),true);
set local role authenticated;
do $$
declare rejected boolean; razorpay_before boolean; cashfree_before boolean; easebuzz_before boolean;
begin
  select live_enabled,cashfree_live_enabled,easebuzz_live_enabled
    into razorpay_before,cashfree_before,easebuzz_before from public.checkout_settings where id;
  perform public.update_gateway_live_availability('ccavenue',false);
  rejected:=false;
  begin perform public.update_live_gateway_settings_v3(razorpay_before,null,null,true);
  exception when check_violation then rejected:=true; end;
  if not rejected then raise exception 'FAIL: locked CCAvenue was enabled.'; end if;
  perform public.update_gateway_live_availability('ccavenue',true);
  if (select ccavenue_live_enabled from public.checkout_settings where id) then
    raise exception 'FAIL: unlocking CCAvenue enabled it.';
  end if;
  perform public.update_live_gateway_settings_v3(razorpay_before,null,null,true);
  if (select not ccavenue_live_enabled or cashfree_live_enabled is distinct from cashfree_before
    or easebuzz_live_enabled is distinct from easebuzz_before from public.checkout_settings where id) then
    raise exception 'FAIL: gateway settings were not preserved.';
  end if;
  perform public.update_gateway_live_availability('ccavenue',false);
  if (select ccavenue_live_enabled from public.checkout_settings where id) then
    raise exception 'FAIL: locking CCAvenue did not disable it.';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
insert into public.carts(id,user_id,delivery_pin_code)
select cart_id,owner_id,'110001' from ccavenue_live_fixture
union all select other_cart_id,other_id,'110001' from ccavenue_live_fixture;
insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url,quantity,unit_price)
select cart_id,product_id::text,variant_id::text,'Test product','Test variant','',1,500 from ccavenue_live_fixture
union all select other_cart_id,product_id::text,variant_id::text,'Test product','Test variant','',1,500 from ccavenue_live_fixture;
insert into public.cart_delivery_details(cart_id,details)
select cart_id,jsonb_build_object('name','Test Buyer','phone','9876543210','email','ccavenue-live-'||owner_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from ccavenue_live_fixture
union all select other_cart_id,jsonb_build_object('name','Other Buyer','phone','9876543210','email','ccavenue-live-'||other_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from ccavenue_live_fixture;
update public.products set published=true,show_price=true,minimum_order_quantity=1 where id=(select product_id from ccavenue_live_fixture);
update public.product_variants set price=500,available_quantity=3,in_stock=true where id=(select variant_id from ccavenue_live_fixture);
set local role service_role;
do $$
declare f record; o public.payment_orders; late public.payment_orders; result jsonb; rejected boolean;
begin
  select * into f from ccavenue_live_fixture;
  update public.checkout_settings set ccavenue_live_enabled=false where id;
  rejected:=false;
  begin perform public.prepare_ccavenue_live_checkout(f.cart_id,f.owner_id,f.request_id);
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: disabled CCAvenue checkout was created.'; end if;
  update public.checkout_settings set gateway_live_availability=jsonb_set(gateway_live_availability,'{ccavenue}','true'::jsonb),
    ccavenue_live_enabled=true where id;
  update public.cart_delivery_details set details=jsonb_set(details,'{name}','"Buyer O''Neil"'::jsonb)
    where cart_id=f.cart_id;
  rejected:=false;
  begin perform public.prepare_ccavenue_live_checkout(f.cart_id,f.owner_id,gen_random_uuid());
  exception when others then rejected:=true; end;
  if not rejected or exists(select 1 from public.payment_orders where cart_id=f.cart_id and checkout_provider='ccavenue') then
    raise exception 'FAIL: unsupported CCAvenue billing name created an order.';
  end if;
  update public.cart_delivery_details set details=jsonb_set(details,'{name}','"Test Buyer"'::jsonb)
    where cart_id=f.cart_id;
  o:=public.prepare_ccavenue_live_checkout(f.cart_id,f.owner_id,f.request_id);
  if o.checkout_provider<>'ccavenue' or o.total_paise<>50000 then raise exception 'FAIL: wrong provider or price.'; end if;
  if (public.prepare_ccavenue_live_checkout(f.cart_id,f.owner_id,f.request_id)).id<>o.id then
    raise exception 'FAIL: preparation was not idempotent.';
  end if;
  o:=public.claim_ccavenue_live_checkout(o.id);
  if o.ccavenue_order_id !~ '^L[a-f0-9]{29}$' or length(o.ccavenue_order_id)<>30
    or o.razorpay_order_id is not null or o.cashfree_order_id is not null or o.easebuzz_txnid is not null then
    raise exception 'FAIL: invalid provider identity.';
  end if;
  rejected:=false;
  begin perform public.claim_ccavenue_live_checkout(o.id); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: duplicate provider claim.'; end if;
  perform public.register_ccavenue_live_checkout(o.id);
  rejected:=false;
  begin perform public.settle_provider_live_checkout(o.id,'ccavenue','123456789',1,'INR');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: mismatched amount settled.'; end if;
  result:=public.settle_provider_live_checkout(o.id,'ccavenue','123456789',50000,'INR');
  if result->>'status'<>'paid' then raise exception 'FAIL: captured payment not settled.'; end if;
  perform public.settle_provider_live_checkout(o.id,'ccavenue','123456789',50000,'INR');
  if (select available_quantity from public.product_variants where id=f.variant_id)<>2 then
    raise exception 'FAIL: duplicate settlement changed stock.';
  end if;
  if (select count(*) from public.order_confirmation_emails where order_id=o.id)<>2 then
    raise exception 'FAIL: order confirmation was missing or duplicated.';
  end if;
  rejected:=false;
  begin perform public.settle_provider_live_checkout(o.id,'ccavenue','987654321',50000,'INR');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: a different payment replaced the settled payment.'; end if;
  late:=public.prepare_ccavenue_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid());
  late:=public.claim_ccavenue_live_checkout(late.id);
  perform public.register_ccavenue_live_checkout(late.id);
  update public.payment_orders set expires_at=now()-interval '1 minute' where id=late.id;
  if not public.release_ccavenue_live_checkout(late.id,'Failure')
    or (select status from public.payment_orders where id=late.id)<>'cancelled' then
    raise exception 'FAIL: final failed transaction was not safely released.';
  end if;
  if public.release_ccavenue_live_checkout(late.id,'Failure') then
    raise exception 'FAIL: a released transaction was released twice.';
  end if;
  rejected:=false;
  begin perform public.release_ccavenue_live_checkout(late.id,'Pending');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: a non-final status released the checkout.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',(select other_id from ccavenue_live_fixture),'role','authenticated')::text,true);
set local role authenticated;
do $$
declare rejected boolean:=false;
begin
  if public.get_live_checkout_status((select request_id from ccavenue_live_fixture)) is not null then
    raise exception 'FAIL: another customer can see the order.';
  end if;
  begin perform public.settle_provider_live_checkout(gen_random_uuid(),'ccavenue','123456789',50000,'INR');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: customer can settle a payment.'; end if;
end $$;
reset role;
rollback;
