begin;
create temporary table invoice_fixture as select gen_random_uuid() user_id, gen_random_uuid() session_id, gen_random_uuid() factor_id;
insert into auth.users(id) select user_id from invoice_fixture;
insert into public.catalogue_admins(user_id) select user_id from invoice_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
  select factor_id,user_id,'totp','verified',now(),now(),'fixture' from invoice_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
  select session_id,user_id,factor_id,'aal2',now(),now() from invoice_fixture;
select set_config('request.jwt.claims',jsonb_build_object('sub',user_id,'role','authenticated','aal','aal2','session_id',session_id,
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text,true)
  from invoice_fixture;
insert into public.invoice_seller_settings(id,name,address) values(true,'Fixture seller','Fixture address')
  on conflict(id) do update set name=excluded.name,address=excluded.address;
do $$
declare
  target uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  final_id uuid := gen_random_uuid();
  online_id uuid;
  online_invoice_order uuid := gen_random_uuid();
  online_invoice uuid := gen_random_uuid();
  actor uuid;
  online_details jsonb;
  rejected boolean;
  details jsonb := '{"reference":"OFF-TEST","orderDate":"2026-01-01","customerName":"Buyer","billingAddress":"Billing","shippingAddress":"Shipping",
    "items":[{"description":"Rose","quantity":2,"unitPaise":10000}],"shippingPaise":1000,"discountPaise":500}';
  payment jsonb := jsonb_build_object('method','UPI','reference','fixture','date',to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD'));
begin
  if not public.is_catalogue_admin() then raise exception 'MFA fixture failed.'; end if;
  perform public.create_invoice_order(target,null,details);
  if public.create_invoice_order(target,null,details) <> target then raise exception 'Order retry failed.'; end if;
  if (select total_paise from public.invoice_orders where id=target) <> 20500 then raise exception 'Order total incorrect.'; end if;
  perform public.issue_invoice(first_id,target,'advance',5000,payment);
  perform public.issue_invoice(first_id,target,'advance',5000,payment);
  if (select count(*) from public.invoices where order_id=target) <> 1 then raise exception 'Receipt retry duplicated payment.'; end if;
  rejected := false;
  begin perform public.issue_invoice(first_id,target,'advance',6000,payment);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Changed retry was accepted.'; end if;
  rejected := false;
  begin perform public.issue_invoice(gen_random_uuid(),target,'advance',16000,payment);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Overpayment was accepted.'; end if;
  perform public.issue_invoice(second_id,target,'advance',3000,payment);
  perform public.issue_invoice(final_id,target,'final',0,'{"method":"","reference":"","date":""}');
  if not exists(select 1 from public.invoices where id=final_id and amount_paise=12500 and previous_advance_paise=8000) then
    raise exception 'Final invoice did not apply all advances.';
  end if;
  rejected := false;
  begin perform public.issue_invoice(gen_random_uuid(),target,'advance',1000,payment);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Advance allowed after final invoice.'; end if;
  rejected := false;
  begin perform public.issue_invoice(gen_random_uuid(),target,'final',0,payment);
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Duplicate final invoice allowed.'; end if;
  rejected := false;
  begin perform public.create_invoice_order(gen_random_uuid(),null,details - 'items');
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Order without items allowed.'; end if;

  select user_id into actor from invoice_fixture;
  insert into public.payment_orders(reference,request_key,created_by,customer_user_id,customer_name,customer_contact,customer_email,delivery_details,
    subtotal_paise,shipping_paise,discount_paise,total_paise,status,paid_at,expires_at,is_live_checkout,razorpay_order_id,razorpay_payment_id)
  values('INVOICE-TEST-'||target,gen_random_uuid(),actor,actor,'Buyer','+919876543210','invoice@example.invalid','{"name":"Buyer"}',
    20000,1000,500,20500,'paid',now(),now()+interval '1 day',true,'order_invoice_'||target,'pay_invoice_'||target)
  returning id into online_id;
  insert into public.payment_order_items(order_id,product_id,variant_id,product_name,variant_name,image_url,unit_price_paise,quantity)
    values(online_id,gen_random_uuid(),gen_random_uuid(),'Rose','','',10000,2);
  online_details := details || jsonb_build_object('reference','INVOICE-TEST-'||target,
    'orderDate',to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD'));
  rejected := false;
  begin
    perform public.create_invoice_order(gen_random_uuid(),online_id,
      jsonb_set(jsonb_set(online_details,'{items,0,quantity}','1'),'{items,0,unitPaise}','20000'));
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Incorrect online items with the same total were accepted.'; end if;
  perform public.create_invoice_order(online_invoice_order,online_id,online_details);
  perform public.issue_invoice(online_invoice,online_invoice_order,'final',0,'{"method":"incorrect"}');
  if not exists(select 1 from public.invoices i where i.id=online_invoice and i.payment->>'method'='razorpay'
    and i.payment->>'reference'='pay_invoice_'||target) then raise exception 'Online payment details were not taken from the paid order.'; end if;
end $$;
set local role authenticated;
do $$
declare
  target uuid := gen_random_uuid();
  document_id uuid := gen_random_uuid();
  rejected boolean := false;
begin
  update public.invoice_seller_settings set name='Verified admin seller' where id;
  perform public.create_invoice_order(target,null,
    '{"orderDate":"2026-01-01","customerName":"Buyer","billingAddress":"Billing","shippingAddress":"Shipping",
      "items":[{"description":"Rose","quantity":1,"unitPaise":10000}],"shippingPaise":0,"discountPaise":0}');
  perform public.issue_invoice(document_id,target,'final',0,'{}');
  if not exists(select 1 from public.invoices where id=document_id and amount_paise=10000
    and seller->>'name'='Verified admin seller') then
    raise exception 'Verified admin cannot issue and read an invoice.';
  end if;
  begin update public.invoices set amount_paise=1 where id=document_id;
  exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Issued invoice can be changed directly.'; end if;
end $$;
reset role;
set local role anon;
do $$
begin
  if has_table_privilege('anon','public.invoices','select') then raise exception 'Anonymous invoice access allowed.'; end if;
  if has_function_privilege('anon','public.issue_invoice(uuid,uuid,text,bigint,jsonb)','execute') then raise exception 'Anonymous issue allowed.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"authenticated","aal":"aal1"}',true);
set local role authenticated;
do $$
declare rejected boolean := false;
begin
  begin perform public.issue_invoice(gen_random_uuid(),gen_random_uuid(),'final',0,'{}');
  exception when others then rejected := true; end;
  if not rejected then raise exception 'Unverified issue allowed.'; end if;
  if exists(select 1 from public.invoices) or exists(select 1 from public.invoice_orders) then
    raise exception 'Unverified user can read invoice records.';
  end if;
end $$;
reset role;
rollback;
