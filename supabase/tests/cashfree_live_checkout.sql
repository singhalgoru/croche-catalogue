begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temporary table cashfree_fixture as
select gen_random_uuid() owner_id, gen_random_uuid() other_id, gen_random_uuid() cart_id,
  gen_random_uuid() other_cart_id, gen_random_uuid() request_id, gen_random_uuid() admin_factor_id,
  gen_random_uuid() admin_session_id, p.id product_id, v.id variant_id
from public.products p join public.product_variants v on v.product_id=p.id limit 1;
grant select on cashfree_fixture to authenticated, service_role;
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
select owner_id,'cashfree-'||owner_id||'@example.invalid',now(),false from cashfree_fixture
union all select other_id,'cashfree-'||other_id||'@example.invalid',now(),false from cashfree_fixture;
insert into public.carts(id,user_id,delivery_pin_code,delivery_estimate)
select cart_id,owner_id,'110001','{"itemCount":1,"minCharge":61}'::jsonb from cashfree_fixture
union all select other_cart_id,other_id,'110001','{"itemCount":1,"minCharge":61}'::jsonb from cashfree_fixture;
insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url,quantity,unit_price)
select cart_id,product_id::text,variant_id::text,'Test product','Test variant','',1,500 from cashfree_fixture
union all select other_cart_id,product_id::text,variant_id::text,'Test product','Test variant','',1,500 from cashfree_fixture;
insert into public.cart_delivery_details(cart_id,details)
select cart_id,jsonb_build_object('name','Test Buyer','phone','9876543210','email','cashfree-'||owner_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from cashfree_fixture
union all select other_cart_id,jsonb_build_object('name','Other Buyer','phone','9876543210','email','cashfree-'||other_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from cashfree_fixture;
update public.products set published=true,show_price=true,minimum_order_quantity=1 where id=(select product_id from cashfree_fixture);
update public.product_variants set price=500,available_quantity=3,in_stock=true where id=(select variant_id from cashfree_fixture);
set local role service_role;
do $$
declare f record; o public.payment_orders; late public.payment_orders; changed public.payment_orders; released public.payment_orders;
  coupon public.welcome_coupons; changed_cart uuid; result jsonb; rejected boolean;
begin
  select * into f from cashfree_fixture;
  if public.live_checkout_shipping_paise(49999,0)<>10000
    or public.live_checkout_shipping_paise(50000,0)<>0
    or public.live_checkout_shipping_paise(50000,5000)<>10000 then
    raise exception 'FAIL: flat shipping threshold or post-discount pricing.';
  end if;
  update public.checkout_settings set cashfree_live_enabled=false,live_enabled=true where id;
  rejected:=false;
  begin perform public.prepare_cashfree_live_checkout(f.cart_id,f.owner_id,f.request_id);
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: disabled Cashfree checkout was created.'; end if;
  update public.checkout_settings set cashfree_live_enabled=true where id;
  update public.welcome_offer set enabled=true;
  coupon:=public.claim_welcome_coupon(f.owner_id);
  update public.welcome_coupons set percent=10,max_discount_rupees=100,minimum_subtotal_rupees=500 where id=coupon.id;
  update public.cart_delivery_details set welcome_coupon_id=coupon.id where cart_id=f.cart_id;
  update public.product_variants set available_quantity=1 where id=f.variant_id;
  o:=public.prepare_cashfree_live_checkout(f.cart_id,f.owner_id,f.request_id);
  if o.checkout_provider<>'cashfree' or o.subtotal_paise<>50000 or o.discount_paise<>5000
    or o.shipping_paise<>10000 or o.total_paise<>55000 then raise exception 'FAIL: provider, server price, coupon or shipping.'; end if;
  if (public.prepare_cashfree_live_checkout(f.cart_id,f.owner_id,f.request_id)).id<>o.id then
    raise exception 'FAIL: preparation was not idempotent.';
  end if;
  rejected:=false;
  begin perform public.prepare_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid());
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: Cashfree reservation did not protect stock across gateways.'; end if;
  update public.product_variants set available_quantity=3 where id=f.variant_id;
  rejected:=false;
  begin perform public.prepare_live_checkout(f.cart_id,f.owner_id,gen_random_uuid());
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: a second gateway bypassed a pending order.'; end if;
  o:=public.claim_cashfree_live_checkout(o.id);
  rejected:=false;
  begin perform public.claim_cashfree_live_checkout(o.id); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: duplicate provider claim.'; end if;
  perform public.register_cashfree_live_session(o.id,'session_fixture');
  rejected:=false;
  begin perform public.settle_provider_live_checkout(o.id,'cashfree','12345',1,'INR');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: mismatched amount settled.'; end if;
  result:=public.settle_provider_live_checkout(o.id,'cashfree','12345',55000,'INR');
  if result->>'status'<>'paid' then raise exception 'FAIL: captured payment not settled.'; end if;
  perform public.settle_provider_live_checkout(o.id,'cashfree','12345',55000,'INR');
  if (select available_quantity from public.product_variants where id=f.variant_id)<>2 then
    raise exception 'FAIL: duplicate payment changed stock.';
  end if;
  if (select count(*) from public.order_confirmation_emails where order_id=o.id)<>2 then
    raise exception 'FAIL: confirmation email queue is missing or duplicated.';
  end if;
  if (select redeemed_order_id from public.welcome_coupons where id=coupon.id)<>o.id then
    raise exception 'FAIL: coupon was not redeemed with the payment.';
  end if;
  if exists(select 1 from public.cart_items where cart_id=f.cart_id) then raise exception 'FAIL: paid cart not cleared.'; end if;
  rejected:=false;
  begin perform public.settle_provider_live_checkout(o.id,'cashfree','67890',55000,'INR');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: another payment replaced the settled payment.'; end if;
  late:=public.prepare_cashfree_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid());
  late:=public.claim_cashfree_live_checkout(late.id);
  perform public.register_cashfree_live_session(late.id,'session_latefixture');
  update public.payment_orders set expires_at=now()-interval '1 minute' where id=late.id;
  result:=public.settle_provider_live_checkout(late.id,'cashfree','98765',50000,'INR');
  if result->>'status'<>'review_required' then raise exception 'FAIL: late payment was confirmed.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>2 then
    raise exception 'FAIL: late payment changed stock.';
  end if;
  if exists(select 1 from public.order_confirmation_emails where order_id=late.id) then
    raise exception 'FAIL: late payment sent confirmation.';
  end if;
  changed_cart:=f.cart_id;
  insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url,quantity,unit_price)
    values(changed_cart,f.product_id::text,f.variant_id::text,'Test product','Test variant','',1,500);
  changed:=public.prepare_cashfree_live_checkout(changed_cart,f.owner_id,gen_random_uuid());
  changed:=public.claim_cashfree_live_checkout(changed.id);
  perform public.register_cashfree_live_session(changed.id,'session_changedfixture');
  update public.cart_items set quantity=2 where cart_id=changed_cart;
  result:=public.settle_provider_live_checkout(changed.id,'cashfree','24680',50000,'INR');
  if result->>'status'<>'paid' or (select quantity from public.cart_items where cart_id=changed_cart)<>2 then
    raise exception 'FAIL: payment did not preserve the edited cart.';
  end if;
  update public.cart_items set quantity=1 where cart_id=changed_cart;
  released:=public.prepare_cashfree_live_checkout(changed_cart,f.owner_id,gen_random_uuid());
  released:=public.claim_cashfree_live_checkout(released.id);
  perform public.register_cashfree_live_session(released.id,'session_releasefixture');
  update public.payment_orders set expires_at=now()-interval '5 minutes',status='expired' where id=released.id;
  if public.release_cashfree_live_checkout(released.id) then raise exception 'FAIL: released inside the grace period.'; end if;
  rejected:=false;
  begin perform public.prepare_cashfree_live_checkout(changed_cart,f.owner_id,gen_random_uuid());
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: claimed expired checkout did not block a new payment.'; end if;
  update public.payment_orders set expires_at=now()-interval '11 minutes' where id=released.id;
  if not public.release_cashfree_live_checkout(released.id)
    or (select status from public.payment_orders where id=released.id)<>'cancelled'
    or (select provider_claimed_at from public.payment_orders where id=released.id) is not null then
    raise exception 'FAIL: verified expired checkout was not released.';
  end if;
  if public.release_cashfree_live_checkout(released.id) then raise exception 'FAIL: release was repeated.'; end if;
  perform public.prepare_cashfree_live_checkout(changed_cart,f.owner_id,gen_random_uuid());
  result:=public.settle_provider_live_checkout(released.id,'cashfree','13579',50000,'INR');
  if result->>'status'<>'review_required' then raise exception 'FAIL: late payment on a released checkout was confirmed.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',(select other_id from cashfree_fixture),'role','authenticated')::text,true);
set local role authenticated;
do $$
declare rejected boolean:=false;
begin
  if public.get_live_checkout_status((select request_id from cashfree_fixture)) is not null then
    raise exception 'FAIL: another customer can see the order.';
  end if;
  if public.get_live_checkout_recovery((select cart_id from cashfree_fixture)) is not null then
    raise exception 'FAIL: another customer can recover the order.';
  end if;
  begin perform public.settle_provider_live_checkout(gen_random_uuid(),'cashfree','12345',55000,'INR');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: customer can settle a payment.'; end if;
end $$;
reset role;
insert into public.catalogue_admins(user_id) select owner_id from cashfree_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select admin_factor_id,owner_id,'totp','verified',now(),now(),'fixture' from cashfree_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select admin_session_id,owner_id,admin_factor_id,'aal2',now(),now() from cashfree_fixture;
select set_config('request.jwt.claims',(select jsonb_build_object('sub',owner_id,'role','authenticated','aal','aal2',
  'session_id',admin_session_id,'amr',jsonb_build_array(jsonb_build_object('method','totp',
  'timestamp',floor(extract(epoch from now())))))::text from cashfree_fixture),true);
set local role authenticated;
do $$
begin
  if not exists(select 1 from jsonb_array_elements(public.get_admin_live_orders()) o
    where o->>'paymentProvider'='cashfree' and o->>'paymentReference'='12345' and o->>'paidAt' is not null) then
    raise exception 'FAIL: verified Cashfree payment details missing from admin history.';
  end if;
end $$;
reset role;
rollback;
