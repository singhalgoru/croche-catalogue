begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temporary table live_fixture as
select gen_random_uuid() as owner_id,gen_random_uuid() as other_id,gen_random_uuid() as cart_id,
  gen_random_uuid() as admin_factor_id,gen_random_uuid() as admin_session_id,
  gen_random_uuid() as other_cart_id,gen_random_uuid() as request_id,p.id as product_id,v.id as variant_id
from public.products p join public.product_variants v on v.product_id=p.id limit 1;
grant all on live_fixture to authenticated,service_role;
create temporary table live_order(id uuid);
grant all on live_order to authenticated,service_role;
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
select owner_id,'live-'||owner_id||'@example.invalid',now(),false from live_fixture
union all select other_id,'live-'||other_id||'@example.invalid',now(),false from live_fixture;
insert into public.carts(id,user_id,delivery_pin_code)
select cart_id,owner_id,'110001' from live_fixture union all select other_cart_id,other_id,'110001' from live_fixture;
insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url,quantity,unit_price)
select cart_id,product_id::text,variant_id::text,'Untrusted snapshot','Test variant','',1,1 from live_fixture
union all select other_cart_id,product_id::text,variant_id::text,'Untrusted snapshot','Test variant','',1,1 from live_fixture;
insert into public.cart_delivery_details(cart_id,details)
select cart_id,jsonb_build_object('name','Live Buyer','phone','9876543210','email','live-'||owner_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from live_fixture
union all select other_cart_id,jsonb_build_object('name','Other Buyer','phone','9876543210','email','live-'||other_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from live_fixture;
update public.products set published=true,show_price=true,minimum_order_quantity=1 where id=(select product_id from live_fixture);
update public.product_variants set price=500,available_quantity=1,in_stock=true where id=(select variant_id from live_fixture);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare f record; previous public.payment_orders; replacement public.payment_orders; key uuid:=gen_random_uuid(); rejected boolean:=false; result jsonb;
begin
  select * into f from live_fixture;
  update public.checkout_settings set live_enabled=true;
  update public.product_variants set available_quantity=3 where id=f.variant_id;
  update public.cart_items set unit_price=500 where cart_id=f.other_cart_id;
  previous:=public.prepare_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid());
  perform set_config('request.jwt.claims',json_build_object('sub',f.other_id,'role','service_role')::text,true);
  result:=public.get_live_checkout_recovery(f.other_cart_id);
  if result->>'requestKey'<>previous.request_key::text or result->>'cartMatches'<>'true' then
    raise exception 'FAIL: another device cannot restore the owned matching checkout.';
  end if;
  perform set_config('request.jwt.claims',json_build_object('sub',f.owner_id,'role','service_role')::text,true);
  if public.get_live_checkout_recovery(f.other_cart_id) is not null then
    raise exception 'FAIL: recovery exposed another customer checkout.';
  end if;
  perform set_config('request.jwt.claims',json_build_object('sub',f.other_id,'role','service_role')::text,true);
  update public.payment_orders set expires_at=now()-interval '1 minute',provider_claimed_at=now() where id=previous.id;
  if public.get_live_checkout_recovery(f.other_cart_id)->>'status'<>'review_required' then
    raise exception 'FAIL: ambiguous provider creation was offered for payment.';
  end if;
  perform public.expire_live_checkouts();
  if (select status from public.payment_orders where id=previous.id)<>'creating_link' then raise exception 'FAIL: ambiguous provider creation was released.'; end if;
  update public.payment_orders set provider_claimed_at=null where id=previous.id;
  perform public.expire_live_checkouts();
  if (select status from public.payment_orders where id=previous.id)<>'expired' then raise exception 'FAIL: unclaimed checkout did not expire.'; end if;
  update public.payment_orders set status='link_created',razorpay_order_id='order_replacefixture' where id=previous.id;
  perform public.expire_live_checkouts();
  if public.get_live_checkout_recovery(f.other_cart_id)->>'status'<>'expired' then
    raise exception 'FAIL: expired provider checkout lost its recovery key.';
  end if;
  update public.cart_items set quantity=2 where cart_id=f.other_cart_id;
  if public.get_live_checkout_recovery(f.other_cart_id)->>'cartMatches'<>'false' then
    raise exception 'FAIL: changed cart incorrectly matched an earlier payment snapshot.';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  begin
    perform public.replace_unattempted_live_checkout(f.other_cart_id,f.owner_id,previous.request_key,key,'order_replacefixture');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: another user replaced checkout.'; end if;
  replacement:=public.replace_unattempted_live_checkout(f.other_cart_id,f.other_id,previous.request_key,key,'order_replacefixture');
  if replacement.total_paise<>100000 then raise exception 'FAIL: replacement did not reprice updated cart.'; end if;
  if (select status from public.payment_orders where id=previous.id)<>'cancelled' then raise exception 'FAIL: old reservation not released.'; end if;
  if (public.replace_unattempted_live_checkout(f.other_cart_id,f.other_id,previous.request_key,key,'order_replacefixture')).id<>replacement.id then
    raise exception 'FAIL: replacement retry duplicated order.';
  end if;
  result:=public.settle_live_checkout(previous.id,'pay_replacelate',50000,'INR');
  if result->>'status'<>'review_required' then raise exception 'FAIL: superseded payment was fulfilled.'; end if;
  if exists(select 1 from public.order_confirmation_emails where order_id=previous.id) then raise exception 'FAIL: superseded payment sent confirmation.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>3 then raise exception 'FAIL: replacement changed stock before payment.'; end if;
  delete from public.payment_orders where id in (previous.id,replacement.id);
  update public.cart_items set quantity=1 where cart_id=f.other_cart_id;
  update public.product_variants set available_quantity=1 where id=f.variant_id;
end;
$$;
do $$
declare f record; rejected boolean:=false; coupon public.welcome_coupons; o public.payment_orders; settled jsonb;
begin
  select * into f from live_fixture;
  update public.checkout_settings set live_enabled=false;
  begin perform public.prepare_live_checkout(f.cart_id,f.owner_id,f.request_id); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: live gate bypassed.'; end if;
  update public.checkout_settings set live_enabled=true;
  update public.cart_delivery_details set details=jsonb_set(details,'{email}','""'::jsonb) where cart_id=f.other_cart_id;
  rejected:=false;
  begin perform public.prepare_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid()); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: checkout without confirmation email accepted.'; end if;
  update public.cart_delivery_details set details=jsonb_set(details,'{email}',to_jsonb('live-'||f.other_id||'@example.invalid')) where cart_id=f.other_cart_id;
  update public.welcome_offer set enabled=true;
  coupon:=public.claim_welcome_coupon(f.owner_id);
  update public.welcome_coupons set percent=10,max_discount_rupees=100,minimum_subtotal_rupees=500 where id=coupon.id;
  update public.cart_delivery_details set welcome_coupon_id=coupon.id where cart_id=f.cart_id;
  o:=public.prepare_live_checkout(f.cart_id,f.owner_id,f.request_id);
  insert into live_order values(o.id);
  if o.subtotal_paise<>50000 or o.discount_paise<>5000 or o.shipping_paise<>10000 or o.total_paise<>55000 then
    raise exception 'FAIL: trusted pricing, coupon or post-discount shipping.';
  end if;
  if o.customer_user_id<>f.owner_id or o.delivery_details->>'addressLine1'<>'12 Test Street' then raise exception 'FAIL: order ownership/address snapshot.'; end if;
  if (public.prepare_live_checkout(f.cart_id,f.owner_id,f.request_id)).id<>o.id then raise exception 'FAIL: idempotent preparation.'; end if;
  rejected:=false;
  begin perform public.prepare_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid()); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: reserved inventory oversold.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>1 then raise exception 'FAIL: unpaid order changed stock.'; end if;
  update public.payment_orders set razorpay_order_id='order_livefixture',status='link_created' where id=o.id;
  rejected:=false;
  begin perform public.settle_live_checkout(o.id,'pay_livefixture',1,'INR'); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: amount mismatch settled.'; end if;
  settled:=public.record_razorpay_checkout_event('live-event','payment.captured','order_livefixture','pay_livefixture',55000,'INR');
  if settled->>'status'<>'paid' then raise exception 'FAIL: captured order not confirmed.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>0 then raise exception 'FAIL: stock not deducted.'; end if;
  if (select redeemed_order_id from public.welcome_coupons where id=coupon.id)<>o.id then raise exception 'FAIL: coupon not consumed.'; end if;
  if (select count(*) from public.order_confirmation_emails where order_id=o.id)<>2 then raise exception 'FAIL: paid order did not queue customer/store emails.'; end if;
  if exists(select 1 from public.cart_items where cart_id=f.cart_id) then raise exception 'FAIL: paid unchanged cart not cleared.'; end if;
  perform public.settle_live_checkout(o.id,'pay_livefixture',55000,'INR');
  perform public.record_razorpay_checkout_event('live-event','payment.captured','order_livefixture','pay_livefixture',55000,'INR');
  if (select count(*) from public.order_confirmation_emails where order_id=o.id)<>2 then raise exception 'FAIL: duplicate settlement duplicated emails.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>0 then raise exception 'FAIL: duplicate settlement changed stock.'; end if;
  update public.product_variants set available_quantity=3,in_stock=true where id=f.variant_id;
  insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url,quantity,unit_price)
    values(f.cart_id,f.product_id::text,f.variant_id::text,'Saved item','Test variant','',1,500);
  o:=public.prepare_live_checkout(f.cart_id,f.owner_id,gen_random_uuid());
  if o.discount_paise<>0 or o.shipping_paise<>0 then raise exception 'FAIL: new order reused a paid coupon or charged shipping at the threshold.'; end if;
  update public.payment_orders set razorpay_order_id='order_secondfixture',status='link_created' where id=o.id;
  update public.cart_items set quantity=2 where cart_id=f.cart_id;
  perform public.settle_live_checkout(o.id,'pay_secondfixture',50000,'INR');
  update public.payment_orders set expires_at=now()-interval '1 minute' where id=o.id;
  perform public.expire_live_checkouts();
  if (select status from public.payment_orders where id=o.id)<>'paid' then raise exception 'FAIL: paid order expired.'; end if;
  if (select quantity from public.cart_items where cart_id=f.cart_id)<>2 then raise exception 'FAIL: concurrent cart edit was lost.'; end if;
  o:=public.prepare_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid());
  update public.payment_orders set razorpay_order_id='order_latefixture',status='link_created',expires_at=now()-interval '1 minute' where id=o.id;
  perform public.expire_live_checkouts();
  if (select status from public.payment_orders where id=o.id)<>'expired' then raise exception 'FAIL: unpaid checkout did not expire.'; end if;
  settled:=public.settle_live_checkout(o.id,'pay_latefixture',50000,'INR');
  if settled->>'status'<>'review_required' then raise exception 'FAIL: late capture confirmed without review.'; end if;
  if exists(select 1 from public.order_confirmation_emails where order_id=o.id) then raise exception 'FAIL: review order queued confirmation.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>2 then raise exception 'FAIL: late capture deducted stock.'; end if;
  rejected:=false;
  begin perform public.settle_live_checkout(o.id,'pay_differentfixture',50000,'INR'); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: review payment identity was overwritten.'; end if;
  update public.payment_orders set status='cancelled' where id=o.id;
  o:=public.prepare_live_checkout(f.other_cart_id,f.other_id,gen_random_uuid());
  update public.payment_orders set razorpay_order_id='order_missingfixture',status='link_created' where id=o.id;
  update public.payment_order_items set product_id=gen_random_uuid() where order_id=o.id;
  settled:=public.settle_live_checkout(o.id,'pay_missingfixture',50000,'INR');
  if settled->>'status'<>'review_required' then raise exception 'FAIL: missing product confirmed without review.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id)<>2 then raise exception 'FAIL: missing product deducted stock.'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',(select owner_id from live_fixture),'role','authenticated')::text,true);
set local role authenticated;
do $$
declare result jsonb; rejected boolean:=false;
begin
  result:=public.get_live_checkout_status((select request_id from live_fixture));
  if result->>'status'<>'paid' then raise exception 'FAIL: owner cannot see confirmation.'; end if;
  result:=public.get_live_checkout_recovery((select cart_id from live_fixture));
  if result->>'status'<>'paid' then raise exception 'FAIL: paid checkout cannot sync after cart settlement.'; end if;
  begin perform public.settle_live_checkout((select id from live_order),'pay_forged',55000,'INR'); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: customer can settle a payment.'; end if;
  if jsonb_array_length(public.get_customer_orders())<>2 then raise exception 'FAIL: live order missing from history.'; end if;
  if exists(select 1 from jsonb_array_elements(public.get_customer_orders()) o where o ? 'paymentReference' or o ? 'paymentProvider') then
    raise exception 'FAIL: admin payment details leaked into customer history.';
  end if;
  rejected:=false;
  begin perform public.get_admin_live_orders(); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: non-admin can list live orders.'; end if;
  rejected:=false;
  begin perform public.hide_cancelled_live_order((select id from live_order)); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: non-admin can hide an order.'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',(select other_id from live_fixture),'role','authenticated')::text,true);
set local role authenticated;
do $$ begin
  if public.get_live_checkout_status((select request_id from live_fixture)) is not null then raise exception 'FAIL: another customer can see confirmation.'; end if;
  if public.get_live_checkout_recovery((select cart_id from live_fixture)) is not null then raise exception 'FAIL: another customer can recover confirmation.'; end if;
end $$;
reset role;
insert into public.catalogue_admins(user_id) select owner_id from live_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select admin_factor_id,owner_id,'totp','verified',now(),now(),'fixture' from live_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select admin_session_id,owner_id,admin_factor_id,'aal2',now(),now() from live_fixture;
create function pg_temp.admin_claims() returns text language sql as $$
  select jsonb_build_object('sub',owner_id,'role','authenticated','aal','aal2','session_id',admin_session_id,
    'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text
  from live_fixture
$$;
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
do $$ begin
  if not exists(select 1 from jsonb_array_elements(public.get_admin_live_orders()) o
    where o->>'id'=(select id::text from live_order) and o->'deliveryDetails'->>'addressLine1'='12 Test Street') then
    raise exception 'FAIL: admin cannot fulfil saved live order.';
  end if;
  if not exists(select 1 from jsonb_array_elements(public.get_admin_live_orders()) o
    where o->>'id'=(select id::text from live_order) and o->>'paymentProvider'='razorpay'
      and o->>'paymentReference'='pay_livefixture' and o->>'paidAt' is not null) then
    raise exception 'FAIL: verified Razorpay payment details missing from admin history.';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
update public.product_variants set available_quantity=10 where id=(select variant_id from live_fixture);
create temporary table hidden_order as
select public.prepare_live_checkout(cart_id,owner_id,gen_random_uuid()) as record from live_fixture;
grant select on hidden_order to authenticated;
update public.payment_orders set status='link_created',razorpay_order_id='order_hiddenfixture'
where id=(select (record).id from hidden_order);
reset role;
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
do $$
declare rejected boolean:=false;
begin
  begin perform public.hide_cancelled_live_order((select id from live_order)); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: paid order hidden.'; end if;
  rejected:=false;
  begin perform public.hide_cancelled_live_order((select (record).id from hidden_order)); exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: awaiting payment order hidden.'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
update public.payment_orders set status='expired' where id=(select (record).id from hidden_order);
reset role;
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
do $$
begin
  perform public.hide_cancelled_live_order((select (record).id from hidden_order));
  if exists(select 1 from jsonb_array_elements(public.get_admin_live_orders()) o where o->>'id'=(select (record).id::text from hidden_order)) then
    raise exception 'FAIL: removed order still visible.';
  end if;
  if not exists(select 1 from jsonb_array_elements(public.get_customer_orders()) o where o->>'id'=(select (record).id::text from hidden_order)) then
    raise exception 'FAIL: hiding expired entry removed customer history.';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
update public.payment_orders set status='cancelled',admin_hidden_at=null where id=(select (record).id from hidden_order);
reset role;
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
select public.hide_cancelled_live_order((select (record).id from hidden_order));
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare result jsonb; target_id uuid:=(select (record).id from hidden_order); amount bigint:=(select (record).total_paise from hidden_order);
begin
  if not exists(select 1 from public.payment_orders where payment_orders.id=target_id and admin_hidden_at is not null) then
    raise exception 'FAIL: payment ledger deleted rather than hidden.';
  end if;
  result:=public.settle_live_checkout(target_id,'pay_hiddenfixture',amount,'INR');
  if result->>'status'<>'review_required' or (select admin_hidden_at from public.payment_orders where payment_orders.id=target_id) is not null then
    raise exception 'FAIL: late payment did not restore visibility for review.';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
do $$
begin
  if not exists(select 1 from jsonb_array_elements(public.get_admin_live_orders()) o where o->>'id'=(select (record).id::text from hidden_order)) then
    raise exception 'FAIL: late payment missing from admin projection.';
  end if;
end;
$$;
do $$
declare rejected boolean:=false; result jsonb; target_id uuid:=(select id from live_order);
begin
  result:=public.update_order_fulfilment(target_id,'confirmed','processing','','','');
  if result->>'status'<>'processing' then raise exception 'FAIL: processing update failed.'; end if;
  if exists(select 1 from public.order_confirmation_emails where order_id=target_id and kind<>'confirmed') then
    raise exception 'FAIL: processing sent a fulfilment email.';
  end if;
  begin perform public.update_order_fulfilment(target_id,'confirmed','shipped','','','');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: stale order update accepted.'; end if;
  rejected:=false;
  begin perform public.update_order_fulfilment(target_id,'processing','shipped','','','javascript:alert(1)');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: unsafe tracking link accepted.'; end if;
  perform public.update_order_fulfilment(target_id,'processing','shipped','Test courier','TRACK123','https://courier.example/track/123');
  if (select count(*) from public.order_confirmation_emails where order_id=target_id and kind='shipped')<>1
    or not exists(select 1 from public.order_confirmation_emails where order_id=target_id and kind='shipped'
      and audience='customer' and recipient=(select customer_email from public.payment_orders where id=target_id)
      and fulfilment_details->>'tracking_number'='TRACK123') then
    raise exception 'FAIL: shipment customer email or tracking snapshot not queued.';
  end if;
  perform public.update_order_fulfilment(target_id,'shipped','shipped','Changed courier','TRACK456','https://courier.example/track/456');
  if (select count(*) from public.order_confirmation_emails where order_id=target_id and kind='shipped')<>1
    or not exists(select 1 from public.order_confirmation_emails where order_id=target_id and kind='shipped'
      and fulfilment_details->>'tracking_number'='TRACK123') then
    raise exception 'FAIL: tracking-only edit duplicated or mutated queued email.';
  end if;
  perform public.update_order_fulfilment(target_id,'shipped','shipped','Test courier','TRACK123','https://courier.example/track/123');
  rejected:=false;
  begin perform public.update_order_fulfilment(target_id,'shipped','processing','','','');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: fulfilment moved backwards.'; end if;
  rejected:=false;
  begin perform public.update_order_fulfilment((select (record).id from hidden_order),'confirmed','processing','','','');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: review order processed.'; end if;
  if not exists(select 1 from jsonb_array_elements(public.get_customer_orders()) o
    where o->>'id'=target_id::text and o->'fulfilment'->>'status'='shipped'
    and o->>'status'='paid' and o->'fulfilment'->>'trackingNumber'='TRACK123') then
    raise exception 'FAIL: customer shipment projection or payment status changed.';
  end if;
  perform public.update_order_fulfilment(target_id,'shipped','delivered','Test courier','TRACK123','https://courier.example/track/123');
  perform public.update_order_fulfilment(target_id,'delivered','delivered','Test courier','TRACK123','https://courier.example/track/123');
  if (select count(*) from public.order_confirmation_emails where order_id=target_id)<>4
    or (select count(*) from public.order_confirmation_emails where order_id=target_id and kind='delivered' and audience='customer')<>1 then
    raise exception 'FAIL: delivered email missing or duplicate status email.';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',(select other_id from live_fixture),'role','authenticated')::text,true);
set local role authenticated;
do $$
declare rejected boolean:=false;
begin
  begin perform public.update_order_fulfilment((select id from live_order),'delivered','delivered','','','');
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: customer updated fulfilment.'; end if;
  rejected:=false;
  begin perform public.update_variant_inventory((select variant_id from live_fixture),1,true,2);
  exception when insufficient_privilege then rejected:=true; end;
  if not rejected then raise exception 'FAIL: customer updated inventory.'; end if;
end;
$$;
reset role;
update public.product_variants set available_quantity=5,in_stock=true where id=(select variant_id from live_fixture);
update public.payment_orders set status='link_created',paid_at=null,expires_at=now()+interval '30 minutes'
  where id=(select id from live_order);
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
do $$
declare rejected boolean:=false; target uuid:=(select variant_id from live_fixture);
begin
  begin perform public.update_variant_inventory(target,5,true,0);
  exception when others then rejected:=position('reserved for active payments' in sqlerrm)>0; end;
  if not rejected then raise exception 'FAIL: reserved stock could be removed.'; end if;
  perform public.update_variant_inventory(target,5,true,4);
  rejected:=false;
  begin perform public.update_variant_inventory(target,5,true,3);
  exception when others then rejected:=position('Stock changed' in sqlerrm)>0; end;
  if not rejected then raise exception 'FAIL: stale inventory update accepted.'; end if;
  if not exists(select 1 from public.product_variants where id=target and available_quantity=4 and in_stock) then
    raise exception 'FAIL: inventory adjustment or conflict handling failed.';
  end if;
end $$;
reset role;
update public.payment_orders set expires_at=now()-interval '1 minute' where id=(select id from live_order);
update public.product_variants set available_quantity=4,in_stock=false where id=(select variant_id from live_fixture);
select set_config('request.jwt.claims',pg_temp.admin_claims(),true);
set local role authenticated;
do $$
declare target uuid:=(select variant_id from live_fixture);
begin
  perform public.update_variant_inventory(target,4,false,3);
  if not exists(select 1 from public.product_variants where id=target and available_quantity=3 and not in_stock) then
    raise exception 'FAIL: updating paused inventory unpaused it.';
  end if;
  perform public.update_variant_inventory(target,3,false,0);
  perform public.update_variant_inventory(target,0,false,2);
  if not exists(select 1 from public.product_variants where id=target and available_quantity=2 and in_stock) then
    raise exception 'FAIL: restocking an empty variant did not make it available.';
  end if;
end $$;
rollback;
