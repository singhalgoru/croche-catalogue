begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
create temporary table retry_fixture as
select gen_random_uuid() owner_id, gen_random_uuid() cart_id, gen_random_uuid() original_request,
  gen_random_uuid() replacement_request, p.id product_id, v.id variant_id
from public.products p join public.product_variants v on v.product_id = p.id limit 1;
grant select on retry_fixture to service_role;
insert into auth.users(id,email,email_confirmed_at,is_anonymous)
select owner_id, 'retry-' || owner_id || '@example.invalid', now(), false from retry_fixture;
insert into public.carts(id,user_id,delivery_pin_code)
select cart_id,owner_id,'110001' from retry_fixture;
insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url,quantity,unit_price)
select cart_id,product_id::text,variant_id::text,'Test product','Test variant','',1,500 from retry_fixture;
insert into public.cart_delivery_details(cart_id,details)
select cart_id,jsonb_build_object('name','Test Buyer','phone','9876543210','email','retry-'||owner_id||'@example.invalid',
  'addressLine1','12 Test Street','addressLine2','','city','Delhi','state','Delhi','pincode','110001') from retry_fixture;
update public.products set published=true,show_price=true,minimum_order_quantity=1 where id=(select product_id from retry_fixture);
update public.product_variants set price=500,available_quantity=5,in_stock=true where id=(select variant_id from retry_fixture);
update public.checkout_settings set gateway_live_availability=jsonb_set(gateway_live_availability,'{easebuzz}','true'::jsonb),
  easebuzz_live_enabled=true where id;
set local role service_role;
do $$
declare f record; original public.payment_orders; replacement public.payment_orders; result jsonb; rejected boolean;
begin
  select * into f from retry_fixture;
  original:=public.prepare_easebuzz_live_checkout(f.cart_id,f.owner_id,f.original_request);
  original:=public.claim_easebuzz_live_checkout(original.id);
  perform public.register_easebuzz_live_checkout(original.id);
  update public.cart_items set quantity=2 where cart_id=f.cart_id;
  rejected:=false;
  begin
    perform public.replace_cancelled_easebuzz_checkout(f.cart_id,f.owner_id,f.original_request,f.replacement_request,original.easebuzz_txnid);
  exception when others then rejected:=true; end;
  if not rejected or (select status from public.payment_orders where id=original.id) <> 'link_created' then
    raise exception 'FAIL: changed cart was not rejected atomically.';
  end if;
  update public.cart_items set quantity=1 where cart_id=f.cart_id;
  replacement:=public.replace_cancelled_easebuzz_checkout(f.cart_id,f.owner_id,f.original_request,f.replacement_request,original.easebuzz_txnid);
  if replacement.easebuzz_previous_order_id is distinct from original.id
    or (select status from public.payment_orders where id=original.id) <> 'cancelled' then
    raise exception 'FAIL: replacement was not linked.';
  end if;
  if (public.replace_cancelled_easebuzz_checkout(f.cart_id,f.owner_id,f.original_request,f.replacement_request,original.easebuzz_txnid)).id <> replacement.id then
    raise exception 'FAIL: replacement was not idempotent.';
  end if;
  rejected:=false;
  begin
    perform public.replace_cancelled_easebuzz_checkout(f.cart_id,f.owner_id,f.original_request,gen_random_uuid(),original.easebuzz_txnid);
  exception when others then rejected:=true; end;
  if not rejected then raise exception 'FAIL: second replacement was allowed.'; end if;
  replacement:=public.claim_easebuzz_live_checkout(replacement.id);
  perform public.register_easebuzz_live_checkout(replacement.id);
  result:=public.settle_provider_live_checkout(original.id,'easebuzz','LATEORIGINAL',original.total_paise,'INR');
  if result->>'status' <> 'review_required' then raise exception 'FAIL: late original payment was not flagged.'; end if;
  result:=public.settle_provider_live_checkout(replacement.id,'easebuzz','NEWPAYMENT',replacement.total_paise,'INR');
  if result->>'status' <> 'review_required' then raise exception 'FAIL: replacement payment bypassed review.'; end if;
  if (select available_quantity from public.product_variants where id=f.variant_id) <> 5 then
    raise exception 'FAIL: conflicting payments changed stock.';
  end if;
  update public.payment_orders set status='cancelled', easebuzz_payment_id=null where id=original.id;
  update public.payment_orders set status='link_created', easebuzz_payment_id=null where id=replacement.id;
  result:=public.settle_provider_live_checkout(replacement.id,'easebuzz','NEWPAYMENT',replacement.total_paise,'INR');
  if result->>'status' <> 'paid' then raise exception 'FAIL: valid replacement payment was not settled.'; end if;
  result:=public.settle_provider_live_checkout(original.id,'easebuzz','LATEORIGINAL',original.total_paise,'INR');
  if result->>'status' <> 'review_required' then raise exception 'FAIL: late original payment after replacement was not flagged.'; end if;
  result:=public.settle_provider_live_checkout(replacement.id,'easebuzz','NEWPAYMENT',replacement.total_paise,'INR');
  if result->>'status' <> 'paid' or (select available_quantity from public.product_variants where id=f.variant_id) <> 4 then
    raise exception 'FAIL: repeated settlement changed the replacement or stock.';
  end if;
end $$;
reset role;
rollback;
