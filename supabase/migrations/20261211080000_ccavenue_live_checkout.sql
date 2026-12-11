alter table public.checkout_settings add column ccavenue_live_enabled boolean not null default false;
alter table public.checkout_settings add constraint ccavenue_live_availability_check
  check (not ccavenue_live_enabled or gateway_live_availability->'ccavenue' = 'true'::jsonb);

alter table public.payment_orders drop constraint payment_orders_checkout_provider_check;
alter table public.payment_orders add constraint payment_orders_checkout_provider_check
  check (checkout_provider in ('razorpay', 'cashfree', 'easebuzz', 'ccavenue'));
alter table public.payment_orders add column ccavenue_order_id text unique;
alter table public.payment_orders add column ccavenue_payment_id text unique;

alter table public.payment_orders drop constraint payment_orders_live_details_check;
alter table public.payment_orders add constraint payment_orders_live_details_check
  check (not is_live_checkout or (
    not is_test_checkout and customer_user_id is not null and delivery_details is not null
    and razorpay_link_id is null and payment_url is null
    and status in ('creating_link','link_created','link_failed','paid','expired','cancelled','review_required')
    and (status not in ('link_created','paid') or
      (checkout_provider = 'razorpay' and razorpay_order_id is not null) or
      (checkout_provider = 'cashfree' and cashfree_order_id is not null) or
      (checkout_provider = 'easebuzz' and easebuzz_txnid is not null) or
      (checkout_provider = 'ccavenue' and ccavenue_order_id is not null))
    and (checkout_provider <> 'razorpay' or
      (cashfree_order_id is null and cashfree_payment_id is null and easebuzz_txnid is null
        and easebuzz_payment_id is null and ccavenue_order_id is null and ccavenue_payment_id is null))
    and (checkout_provider <> 'cashfree' or
      (razorpay_order_id is null and razorpay_payment_id is null and easebuzz_txnid is null and easebuzz_payment_id is null
        and ccavenue_order_id is null and ccavenue_payment_id is null
        and (cashfree_order_id is null or cashfree_order_id ~ '^LUVIA_[0-9a-f]{32}$')))
    and (checkout_provider <> 'easebuzz' or
      (razorpay_order_id is null and razorpay_payment_id is null and cashfree_order_id is null and cashfree_payment_id is null
        and ccavenue_order_id is null and ccavenue_payment_id is null
        and (easebuzz_txnid is null or easebuzz_txnid ~ '^EB[0-9a-f]{23}$')))
    and (checkout_provider <> 'ccavenue' or
      (razorpay_order_id is null and razorpay_payment_id is null
        and cashfree_order_id is null and cashfree_payment_id is null
        and easebuzz_txnid is null and easebuzz_payment_id is null
        and (ccavenue_order_id is null or ccavenue_order_id ~ '^L[a-f0-9]{29}$')
        and (ccavenue_payment_id is null or ccavenue_payment_id ~ '^[0-9]{1,30}$')))
  ));

create function public.update_live_gateway_settings_v3(
  p_razorpay boolean, p_cashfree boolean, p_easebuzz boolean, p_ccavenue boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_razorpay is null then raise exception 'Razorpay availability is required.' using errcode = '22023'; end if;
  update public.checkout_settings set live_enabled = p_razorpay,
    cashfree_live_enabled = coalesce(p_cashfree, cashfree_live_enabled),
    easebuzz_live_enabled = coalesce(p_easebuzz, easebuzz_live_enabled),
    ccavenue_live_enabled = coalesce(p_ccavenue, ccavenue_live_enabled) where id;
  if not found then raise exception 'Checkout settings are not initialized.'; end if;
  return true;
end;
$$;
revoke all on function public.update_live_gateway_settings_v3(boolean,boolean,boolean,boolean) from public, anon;
grant execute on function public.update_live_gateway_settings_v3(boolean,boolean,boolean,boolean) to authenticated;

create or replace function public.update_gateway_live_availability(p_provider text, p_available boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_provider is null or p_provider not in ('razorpay','cashfree','easebuzz','payu','ccavenue','phonepe')
    or p_available is null then
    raise exception 'A valid payment gateway and availability are required.' using errcode = '22023';
  end if;
  update public.checkout_settings set
    gateway_live_availability = jsonb_set(gateway_live_availability, array[p_provider], to_jsonb(p_available)),
    live_enabled = case when p_provider = 'razorpay' and not p_available then false else live_enabled end,
    cashfree_live_enabled = case when p_provider = 'cashfree' and not p_available then false else cashfree_live_enabled end,
    easebuzz_live_enabled = case when p_provider = 'easebuzz' and not p_available then false else easebuzz_live_enabled end,
    ccavenue_live_enabled = case when p_provider = 'ccavenue' and not p_available then false else ccavenue_live_enabled end
  where id;
  if not found then raise exception 'Checkout settings are not initialized.'; end if;
  return true;
end;
$$;

create or replace function public.prepare_provider_live_checkout(
  target_cart_id uuid, owner_id uuid, request_id uuid, p_provider text)
returns public.payment_orders language plpgsql security definer set search_path = ''
as $$
declare
  cart public.carts; details public.cart_delivery_details; result public.payment_orders;
  coupon public.welcome_coupons; campaign public.campaign_coupons;
  verified_email text; line record; subtotal bigint := 0; discount bigint := 0;
  shipping bigint := 10000; reserved bigint; item_count integer := 0; line_count integer := 0;
  percent integer := 0; cap integer := 0; minimum integer := 0;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if p_provider is null or p_provider not in ('razorpay','cashfree','easebuzz','ccavenue') then raise exception 'Invalid payment provider.'; end if;
  if not exists(select 1 from public.checkout_settings where id and
    case p_provider when 'razorpay' then live_enabled when 'cashfree' then cashfree_live_enabled
      when 'easebuzz' then easebuzz_live_enabled else ccavenue_live_enabled end) then
    raise exception 'Online payments are not enabled yet.';
  end if;
  if request_id is null or owner_id is null then raise exception 'A checkout request and cart owner are required.'; end if;
  select * into cart from public.carts where id=target_cart_id and user_id=owner_id and expires_at>now() for update;
  if not found then raise exception 'An active owned cart is required.'; end if;
  perform public.check_cart_write_limit(owner_id,'write');
  select * into result from public.payment_orders where created_by=owner_id and request_key=request_id;
  if found then
    if not result.is_live_checkout or result.cart_id is distinct from target_cart_id
      or result.checkout_provider is distinct from p_provider then raise exception 'Request key belongs to another checkout.'; end if;
    return result;
  end if;
  if exists(select 1 from public.payment_orders where cart_id=cart.id and not is_test_checkout
    and (status='review_required' or (is_live_checkout and provider_claimed_at is not null and razorpay_order_id is null)
      or (status in ('creating_link','link_created') and expires_at>now()))) then
    raise exception 'This cart has a pending payment. Resume it or contact Luvia before paying again.';
  end if;
  select * into details from public.cart_delivery_details where cart_id=cart.id;
  if not found then raise exception 'Save your delivery address before payment.'; end if;
  details.details := public.clean_customer_address(details.details, coalesce(details.details->>'email',''));
  if cart.delivery_pin_code is distinct from details.details->>'pincode' then raise exception 'Save the matching delivery pincode before payment.'; end if;
  select lower(email) into verified_email from auth.users where id=owner_id and email_confirmed_at is not null and not coalesce(is_anonymous,false);
  if details.welcome_coupon_id is not null then
    select * into coupon from public.welcome_coupons where id=details.welcome_coupon_id for update;
    if coupon.id is null or coupon.user_id<>owner_id or verified_email is distinct from coupon.email
      or coupon.expires_at<=now() or coupon.redeemed_order_id is not null
      or exists(select 1 from public.manual_coupon_redemptions where welcome_coupon_id=coupon.id)
      or exists(select 1 from public.payment_orders where welcome_coupon_id=coupon.id and
        (status in ('paid','review_required') or (status in ('creating_link','link_created') and expires_at>now()))) then
      raise exception 'The welcome coupon is expired, reserved or already used. Sign in with its verified account.';
    end if;
    percent:=coupon.percent; cap:=coupon.max_discount_rupees; minimum:=coupon.minimum_subtotal_rupees;
  elsif details.campaign_coupon_id is not null then
    select * into campaign from public.campaign_coupons where id=details.campaign_coupon_id for update;
    if campaign.id is null or not campaign.enabled or campaign.expires_at<=now()
      or public.campaign_coupon_usage_count(campaign.id)>=campaign.max_redemptions then raise exception 'This coupon is unavailable.'; end if;
    if campaign.first_order_only and verified_email is null then raise exception 'Verify your email to use this first-order coupon.'; end if;
    percent:=campaign.percent; cap:=campaign.max_discount_rupees; minimum:=campaign.minimum_subtotal_rupees;
  end if;
  if coupon.id is not null or campaign.first_order_only then
    if exists(select 1 from public.payment_orders where not is_test_checkout and status in ('paid','review_required')
      and (customer_user_id=owner_id or lower(customer_email)=verified_email))
      or exists(select 1 from public.manual_coupon_redemptions where customer_id=owner_id or customer_email=verified_email) then
      raise exception 'This coupon is for your first order only.';
    end if;
    details.details:=jsonb_set(details.details,'{email}',to_jsonb(verified_email));
  end if;
  if p_provider in ('easebuzz','ccavenue') and (coalesce(details.details->>'email','') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or position('|' in coalesce(details.details->>'email',''))>0
    or position('|' in coalesce(details.details->>'name',''))>0) then
    raise exception 'A valid email address is required for this payment method.';
  end if;
  if p_provider='ccavenue' and (
    btrim(coalesce(details.details->>'name','')) !~ '^[A-Za-z]+([ ][A-Za-z]+)*$'
    or length(btrim(coalesce(details.details->>'name',''))) not between 1 and 60
    or coalesce(details.details->>'phone','') !~ '^[6-9][0-9]{9}$'
    or length(coalesce(details.details->>'email',''))>70) then
    raise exception 'CCAvenue requires a supported customer name, email and Indian mobile number.';
  end if;
  insert into public.payment_orders(reference,request_key,cart_id,created_by,customer_name,customer_contact,
    customer_email,delivery_pincode,delivery_details,subtotal_paise,shipping_paise,total_paise,status,expires_at,is_live_checkout,checkout_provider)
  values('LUV-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),request_id,cart.id,owner_id,
    details.details->>'name','+91'||(details.details->>'phone'),nullif(details.details->>'email',''),
    cart.delivery_pin_code,details.details,100,0,100,'creating_link',now()+interval '30 minutes',true,p_provider)
  returning * into result;
  for line in
    select p.id as product_id,p.name as product_name,p.public_slug,p.published,p.minimum_order_quantity,p.show_price,
      v.id as variant_id,v.name as variant_name,v.image_url,v.in_stock,v.available_quantity,
      coalesce(v.price,p.price) as price, ci.quantity
    from public.cart_items ci join public.products p on p.id=ci.product_id::uuid
    join public.product_variants v on v.id=ci.variant_id::uuid and v.product_id=p.id
    where ci.cart_id=cart.id order by p.id,v.id for update of p,v
  loop
    select coalesce(sum(i.quantity),0) into reserved from public.payment_order_items i
      join public.payment_orders o on o.id=i.order_id where i.variant_id=line.variant_id and not o.is_test_checkout
      and o.status in ('creating_link','link_created') and o.expires_at>now();
    if not line.published or not line.in_stock or line.quantity>line.available_quantity-reserved
      or line.quantity<coalesce(line.minimum_order_quantity,1) then raise exception 'A cart item is unavailable or has an invalid quantity.'; end if;
    if not line.show_price or line.price is null or line.price<=0 then raise exception 'Every item needs a listed price before payment.'; end if;
    subtotal:=subtotal+round(line.price*100)::bigint*line.quantity;
    item_count:=item_count+line.quantity; line_count:=line_count+1;
    insert into public.payment_order_items(order_id,product_id,variant_id,product_name,variant_name,product_public_slug,image_url,unit_price_paise,quantity)
    values(result.id,line.product_id,line.variant_id,line.product_name,line.variant_name,line.public_slug,line.image_url,round(line.price*100)::bigint,line.quantity);
  end loop;
  if item_count=0 or line_count<>(select count(*) from public.cart_items where cart_id=cart.id) then raise exception 'Add available items before payment.'; end if;
  if subtotal<minimum::bigint*100 then raise exception 'Add more items to meet the coupon minimum of ₹%. Shipping is excluded.',minimum; end if;
  discount:=least((subtotal*percent/10000)*100,cap::bigint*100);
  if subtotal-discount>=50000 then shipping:=0;
  elsif cart.delivery_estimate is not null and cart.delivery_pin_code is not null
    and (cart.delivery_estimate->>'itemCount')::integer=item_count then
    shipping:=ceil((cart.delivery_estimate->>'minCharge')::numeric/10)::bigint*1000;
  end if;
  if shipping is null or shipping<0 or subtotal-discount+shipping not between 100 and 100000000 then raise exception 'Invalid payment amount.'; end if;
  update public.payment_orders set subtotal_paise=subtotal,shipping_paise=shipping,discount_paise=discount,
    total_paise=subtotal-discount+shipping,welcome_coupon_id=coupon.id,campaign_coupon_id=campaign.id,
    coupon_customer_id=case when coupon.id is not null or campaign.first_order_only then owner_id else null end
    where id=result.id returning * into result;
  return result;
end;
$$;

create function public.prepare_ccavenue_live_checkout(target_cart_id uuid, owner_id uuid, request_id uuid)
returns public.payment_orders language sql security definer set search_path = ''
as $$ select public.prepare_provider_live_checkout(target_cart_id, owner_id, request_id, 'ccavenue') $$;
revoke all on function public.prepare_ccavenue_live_checkout(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_ccavenue_live_checkout(uuid,uuid,uuid) to service_role;

create function public.claim_ccavenue_live_checkout(p_order_id uuid)
returns public.payment_orders language plpgsql security definer set search_path = ''
as $$
declare result public.payment_orders;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  update public.payment_orders set provider_claimed_at=now(),
    ccavenue_order_id='L'||substr(replace(gen_random_uuid()::text,'-',''),1,29), updated_at=now()
  where id=p_order_id and is_live_checkout and checkout_provider='ccavenue' and status='creating_link'
    and provider_claimed_at is null and ccavenue_order_id is null and expires_at>now()
  returning * into result;
  if not found then raise exception 'Checkout creation is already in progress or needs review.'; end if;
  return result;
end;
$$;
revoke all on function public.claim_ccavenue_live_checkout(uuid) from public, anon, authenticated;
grant execute on function public.claim_ccavenue_live_checkout(uuid) to service_role;

create function public.register_ccavenue_live_checkout(p_order_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  update public.payment_orders set status='link_created',updated_at=now()
  where id=p_order_id and is_live_checkout and checkout_provider='ccavenue' and status='creating_link'
    and provider_claimed_at is not null and ccavenue_order_id is not null and expires_at>now();
  if not found then raise exception 'Checkout is no longer available; check payment status.'; end if;
end;
$$;
revoke all on function public.register_ccavenue_live_checkout(uuid) from public, anon, authenticated;
grant execute on function public.register_ccavenue_live_checkout(uuid) to service_role;

create function public.release_ccavenue_live_checkout(p_order_id uuid, p_final_status text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if p_final_status is null or p_final_status not in ('Failure','Aborted','Invalid') then
    raise exception 'A final non-payment status is required.';
  end if;
  update public.payment_orders set status='cancelled',provider_claimed_at=null,updated_at=now()
  where id=p_order_id and is_live_checkout and checkout_provider='ccavenue'
    and status in ('link_created','expired','review_required')
    and provider_claimed_at is not null and ccavenue_order_id is not null and ccavenue_payment_id is null;
  return found;
end;
$$;
revoke all on function public.release_ccavenue_live_checkout(uuid,text) from public, anon, authenticated;
grant execute on function public.release_ccavenue_live_checkout(uuid,text) to service_role;

create or replace function public.settle_provider_live_checkout(
  p_order_id uuid, p_provider text, payment_id text, amount_paise bigint, payment_currency text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare target public.payment_orders; item record; available bigint; coupon public.welcome_coupons; locked_cart_id uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if p_provider is null or p_provider not in ('razorpay','cashfree','easebuzz','ccavenue') then raise exception 'Invalid payment provider.'; end if;
  select o.cart_id into locked_cart_id from public.payment_orders o where o.id=p_order_id;
  perform 1 from public.carts where id=locked_cart_id for update;
  select * into target from public.payment_orders where id=p_order_id and is_live_checkout and checkout_provider=p_provider for update;
  if not found or payment_id is null
    or (p_provider='razorpay' and payment_id !~ '^pay_[A-Za-z0-9]+$')
    or (p_provider='cashfree' and (payment_id !~ '^[0-9]{1,32}$' or target.cashfree_order_id is null))
    or (p_provider='easebuzz' and (payment_id !~ '^[A-Za-z0-9_-]{1,64}$' or target.easebuzz_txnid is null))
    or (p_provider='ccavenue' and (payment_id !~ '^[0-9]{1,30}$' or target.ccavenue_order_id is null)) then
    raise exception 'Live order not found or invalid payment.';
  end if;
  if target.total_paise is distinct from amount_paise or target.currency is distinct from payment_currency then raise exception 'Captured amount or currency does not match.'; end if;
  if (p_provider='razorpay' and target.razorpay_payment_id is not null and target.razorpay_payment_id is distinct from payment_id)
    or (p_provider='cashfree' and target.cashfree_payment_id is not null and target.cashfree_payment_id is distinct from payment_id)
    or (p_provider='easebuzz' and target.easebuzz_payment_id is not null and target.easebuzz_payment_id is distinct from payment_id)
    or (p_provider='ccavenue' and target.ccavenue_payment_id is not null and target.ccavenue_payment_id is distinct from payment_id) then
    raise exception 'Order already has a different payment.';
  end if;
  if target.status='paid' then
    if (p_provider='razorpay' and target.razorpay_payment_id is distinct from payment_id)
      or (p_provider='cashfree' and target.cashfree_payment_id is distinct from payment_id)
      or (p_provider='easebuzz' and target.easebuzz_payment_id is distinct from payment_id)
      or (p_provider='ccavenue' and target.ccavenue_payment_id is distinct from payment_id) then
      raise exception 'Order already has a different payment.';
    end if;
    return jsonb_build_object('status','paid','reference',target.reference);
  end if;
  if target.status<>'link_created' or target.expires_at<=now() then
    update public.payment_orders set status='review_required',
      razorpay_payment_id=case when p_provider='razorpay' then payment_id else razorpay_payment_id end,
      cashfree_payment_id=case when p_provider='cashfree' then payment_id else cashfree_payment_id end,
      easebuzz_payment_id=case when p_provider='easebuzz' then payment_id else easebuzz_payment_id end,
      ccavenue_payment_id=case when p_provider='ccavenue' then payment_id else ccavenue_payment_id end where id=target.id;
    return jsonb_build_object('status','review_required','reference',target.reference);
  end if;
  if target.welcome_coupon_id is not null then
    select * into coupon from public.welcome_coupons where id=target.welcome_coupon_id for update;
    if coupon.redeemed_order_id is not null or exists(select 1 from public.manual_coupon_redemptions where welcome_coupon_id=coupon.id) then
      update public.payment_orders set status='review_required',
        razorpay_payment_id=case when p_provider='razorpay' then payment_id else razorpay_payment_id end,
        cashfree_payment_id=case when p_provider='cashfree' then payment_id else cashfree_payment_id end,
        easebuzz_payment_id=case when p_provider='easebuzz' then payment_id else easebuzz_payment_id end,
        ccavenue_payment_id=case when p_provider='ccavenue' then payment_id else ccavenue_payment_id end where id=target.id;
      return jsonb_build_object('status','review_required','reference',target.reference);
    end if;
  end if;
  if not exists(select 1 from public.payment_order_items where order_id=target.id)
    or exists(select 1 from public.payment_order_items i where i.order_id=target.id and
      (not exists(select 1 from public.products p where p.id=i.product_id)
        or not exists(select 1 from public.product_variants v where v.id=i.variant_id and v.product_id=i.product_id))) then
    update public.payment_orders set status='review_required',
      razorpay_payment_id=case when p_provider='razorpay' then payment_id else razorpay_payment_id end,
      cashfree_payment_id=case when p_provider='cashfree' then payment_id else cashfree_payment_id end,
      easebuzz_payment_id=case when p_provider='easebuzz' then payment_id else easebuzz_payment_id end,
      ccavenue_payment_id=case when p_provider='ccavenue' then payment_id else ccavenue_payment_id end where id=target.id;
    return jsonb_build_object('status','review_required','reference',target.reference);
  end if;
  for item in select i.*,p.id as locked_product from public.payment_order_items i
    join public.products p on p.id=i.product_id where i.order_id=target.id order by p.id,i.variant_id for update of p
  loop
    select available_quantity into available from public.product_variants where id=item.variant_id and product_id=item.product_id for update;
    if not found or available<item.quantity then
      update public.payment_orders set status='review_required',
        razorpay_payment_id=case when p_provider='razorpay' then payment_id else razorpay_payment_id end,
        cashfree_payment_id=case when p_provider='cashfree' then payment_id else cashfree_payment_id end,
        easebuzz_payment_id=case when p_provider='easebuzz' then payment_id else easebuzz_payment_id end,
        ccavenue_payment_id=case when p_provider='ccavenue' then payment_id else ccavenue_payment_id end where id=target.id;
      return jsonb_build_object('status','review_required','reference',target.reference);
    end if;
  end loop;
  for item in select * from public.payment_order_items where order_id=target.id order by product_id,variant_id loop
    update public.product_variants set available_quantity=available_quantity-item.quantity,
      in_stock=available_quantity-item.quantity>0,updated_at=now() where id=item.variant_id;
    update public.products set in_stock=exists(select 1 from public.product_variants where product_id=products.id and in_stock),
      updated_at=now() where id=item.product_id;
  end loop;
  update public.payment_orders set status='paid',paid_at=now(),
    razorpay_payment_id=case when p_provider='razorpay' then payment_id else razorpay_payment_id end,
    cashfree_payment_id=case when p_provider='cashfree' then payment_id else cashfree_payment_id end,
    easebuzz_payment_id=case when p_provider='easebuzz' then payment_id else easebuzz_payment_id end,
    ccavenue_payment_id=case when p_provider='ccavenue' then payment_id else ccavenue_payment_id end,
    provider_claimed_at=case when p_provider in ('cashfree','easebuzz','ccavenue') then null else provider_claimed_at end,
    updated_at=now() where id=target.id;
  update public.welcome_coupons set redeemed_order_id=target.id where id=target.welcome_coupon_id;
  if (select count(*) from public.cart_items where cart_id=target.cart_id) =
    (select count(*) from public.payment_order_items where order_id=target.id)
    and not exists(select 1 from public.cart_items ci where ci.cart_id=target.cart_id and
      not exists(select 1 from public.payment_order_items i where i.order_id=target.id
        and i.product_id::text=ci.product_id and i.variant_id::text=ci.variant_id and i.quantity=ci.quantity)) then
    delete from public.cart_items where cart_id=target.cart_id;
    update public.cart_delivery_details set welcome_coupon_id=null,campaign_coupon_id=null where cart_id=target.cart_id;
  end if;
  return jsonb_build_object('status','paid','reference',target.reference);
end;
$$;

create or replace function public.get_live_checkout_recovery(target_cart_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to your cart session first.'; end if;
  select jsonb_build_object(
    'requestKey', request_key,
    'status', case
      when status = 'creating_link' and provider_claimed_at is not null and razorpay_order_id is null then 'review_required'
      when checkout_provider in ('cashfree','easebuzz','ccavenue') and status = 'expired' then 'review_required'
      else status
    end,
    'provider', checkout_provider,
    'reference', reference,
    'cartMatches', exists(
      select 1 from public.carts c join public.cart_delivery_details d on d.cart_id = c.id
      where c.id = o.cart_id and c.user_id = auth.uid()
        and d.details = o.delivery_details
        and c.delivery_pin_code is not distinct from o.delivery_pincode
        and d.welcome_coupon_id is not distinct from o.welcome_coupon_id
        and d.campaign_coupon_id is not distinct from o.campaign_coupon_id
        and not exists(
          (select variant_id::text, quantity, unit_price_paise from public.payment_order_items where order_id = o.id
           except select variant_id, quantity, round(unit_price * 100)::bigint from public.cart_items where cart_id = c.id)
          union all
          (select variant_id, quantity, round(unit_price * 100)::bigint from public.cart_items where cart_id = c.id
           except select variant_id::text, quantity, unit_price_paise from public.payment_order_items where order_id = o.id)
        )
        and o.shipping_paise = case
          when o.subtotal_paise - o.discount_paise >= 50000 then 0
          when c.delivery_estimate is not null and
            (c.delivery_estimate->>'itemCount')::integer = (select sum(quantity) from public.cart_items where cart_id = c.id)
            then ceil((c.delivery_estimate->>'minCharge')::numeric / 10)::bigint * 1000
          else 10000 end
    )
  ) into result
  from public.payment_orders o
  where customer_user_id = auth.uid() and created_by = auth.uid() and cart_id = target_cart_id and is_live_checkout
    and (
      (status = 'paid' and not exists(select 1 from public.cart_items where cart_id = target_cart_id))
      or status = 'review_required'
      or (status in ('creating_link', 'link_created') and expires_at > now())
      or (status = 'creating_link' and provider_claimed_at is not null and razorpay_order_id is null)
      or (status = 'expired' and (razorpay_order_id is not null
        or (checkout_provider in ('cashfree','easebuzz','ccavenue') and provider_claimed_at is not null)))
    )
  order by
    case
      when status = 'paid' then 0
      when status = 'review_required' or (status = 'creating_link' and provider_claimed_at is not null and razorpay_order_id is null)
        or (checkout_provider in ('cashfree','easebuzz','ccavenue') and status = 'expired') then 1
      else 2
    end,
    created_at desc
  limit 1;
  return result;
end;
$$;

create or replace function public.get_admin_campaign_coupons(archived boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_catalogue_admin() then raise exception 'Only catalogue admins can view coupon usage.'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'used_count', (select count(*) from public.payment_orders o
        where o.campaign_coupon_id=c.id and not o.is_test_checkout
          and (o.status='paid' or (o.status='review_required'
            and (o.razorpay_payment_id is not null or o.cashfree_payment_id is not null
              or o.easebuzz_payment_id is not null or o.ccavenue_payment_id is not null))))
        + (select count(*) from public.manual_coupon_redemptions r where r.campaign_coupon_id=c.id),
      'reserved_count', (select count(*) from public.payment_orders o
        where o.campaign_coupon_id=c.id and not o.is_test_checkout
          and ((o.status in ('creating_link','link_created') and o.expires_at>now())
            or (o.status='review_required' and o.razorpay_payment_id is null and o.cashfree_payment_id is null
              and o.easebuzz_payment_id is null and o.ccavenue_payment_id is null)))
    ) order by c.created_at desc, c.id)
    from (select * from public.campaign_coupons where (archived_at is not null)=archived
      order by created_at desc,id limit 50) c
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_admin_live_orders(page_offset integer default 0)
returns jsonb language sql security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(entry || jsonb_build_object(
    'paymentProvider', case when o.status = 'paid' then o.checkout_provider else null end,
    'paymentReference', case when o.status = 'paid' then
      case o.checkout_provider when 'cashfree' then o.cashfree_payment_id
        when 'razorpay' then o.razorpay_payment_id when 'easebuzz' then o.easebuzz_payment_id
        when 'ccavenue' then o.ccavenue_payment_id else null end
      else null end
  ) order by position), '[]'::jsonb)
  from jsonb_array_elements(public.get_admin_live_orders_before_payment_details(page_offset))
    with ordinality as items(entry, position)
  join public.payment_orders o on o.id = (entry->>'id')::uuid;
$$;
