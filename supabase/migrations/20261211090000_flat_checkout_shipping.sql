alter function public.prepare_provider_live_checkout(uuid, uuid, uuid, text)
  rename to prepare_provider_live_checkout_with_estimate;

create function public.live_checkout_shipping_paise(p_subtotal_paise bigint, p_discount_paise bigint)
returns bigint language sql immutable set search_path = ''
as $$
  select case when p_subtotal_paise - p_discount_paise >= 50000 then 0::bigint else 10000::bigint end
$$;
revoke all on function public.live_checkout_shipping_paise(bigint,bigint) from public, anon, authenticated;
grant execute on function public.live_checkout_shipping_paise(bigint,bigint) to service_role;

create function public.prepare_provider_live_checkout(
  target_cart_id uuid, owner_id uuid, request_id uuid, p_provider text)
returns public.payment_orders language plpgsql security definer set search_path = ''
as $$
declare result public.payment_orders; shipping bigint; order_id uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  result := public.prepare_provider_live_checkout_with_estimate(target_cart_id, owner_id, request_id, p_provider);
 order_id := result.id;
 select o.* into result from public.payment_orders o where o.id = order_id for update;
  if result.status = 'creating_link' and result.provider_claimed_at is null
    and result.razorpay_order_id is null and result.cashfree_order_id is null
    and result.easebuzz_txnid is null and result.ccavenue_order_id is null then
    shipping := public.live_checkout_shipping_paise(result.subtotal_paise, result.discount_paise);
    update public.payment_orders set shipping_paise = shipping,
      total_paise = subtotal_paise - discount_paise + shipping, updated_at = now()
    where id = order_id and status = 'creating_link' and provider_claimed_at is null
      and razorpay_order_id is null and cashfree_order_id is null
      and easebuzz_txnid is null and ccavenue_order_id is null
    returning * into result;
  end if;
  return result;
end;
$$;
revoke all on function public.prepare_provider_live_checkout(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.prepare_provider_live_checkout(uuid,uuid,uuid,text) to service_role;

create or replace function public.prepare_live_checkout(target_cart_id uuid, owner_id uuid, request_id uuid)
returns public.payment_orders language sql security definer set search_path = ''
as $$ select public.prepare_provider_live_checkout(target_cart_id, owner_id, request_id, 'razorpay') $$;
revoke all on function public.prepare_live_checkout(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_live_checkout(uuid,uuid,uuid) to service_role;

create or replace function public.prepare_cashfree_live_checkout(target_cart_id uuid, owner_id uuid, request_id uuid)
returns public.payment_orders language sql security definer set search_path = ''
as $$ select public.prepare_provider_live_checkout(target_cart_id, owner_id, request_id, 'cashfree') $$;
revoke all on function public.prepare_cashfree_live_checkout(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_cashfree_live_checkout(uuid,uuid,uuid) to service_role;

create or replace function public.prepare_easebuzz_live_checkout(target_cart_id uuid, owner_id uuid, request_id uuid)
returns public.payment_orders language sql security definer set search_path = ''
as $$ select public.prepare_provider_live_checkout(target_cart_id, owner_id, request_id, 'easebuzz') $$;
revoke all on function public.prepare_easebuzz_live_checkout(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_easebuzz_live_checkout(uuid,uuid,uuid) to service_role;

create or replace function public.prepare_ccavenue_live_checkout(target_cart_id uuid, owner_id uuid, request_id uuid)
returns public.payment_orders language sql security definer set search_path = ''
as $$ select public.prepare_provider_live_checkout(target_cart_id, owner_id, request_id, 'ccavenue') $$;
revoke all on function public.prepare_ccavenue_live_checkout(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_ccavenue_live_checkout(uuid,uuid,uuid) to service_role;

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
        and (
          o.shipping_paise = public.live_checkout_shipping_paise(o.subtotal_paise, o.discount_paise)
          or (
            o.subtotal_paise - o.discount_paise < 50000
            and c.delivery_estimate is not null
            and (c.delivery_estimate->>'itemCount')::integer =
              (select sum(quantity) from public.cart_items where cart_id = c.id)
            and o.shipping_paise =
              ceil((c.delivery_estimate->>'minCharge')::numeric / 10)::bigint * 1000
          )
        )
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
revoke all on function public.get_live_checkout_recovery(uuid) from public, anon;
grant execute on function public.get_live_checkout_recovery(uuid) to authenticated;
