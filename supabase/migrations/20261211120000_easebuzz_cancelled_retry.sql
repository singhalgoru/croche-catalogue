alter table public.payment_orders
  add column easebuzz_previous_order_id uuid references public.payment_orders(id);

create unique index payment_orders_easebuzz_previous_order_unique
  on public.payment_orders(easebuzz_previous_order_id)
  where easebuzz_previous_order_id is not null;

create function public.replace_cancelled_easebuzz_checkout(
  target_cart_id uuid, owner_id uuid, previous_request_id uuid, request_id uuid, expected_txnid text)
returns public.payment_orders language plpgsql security definer set search_path = ''
as $$
declare previous public.payment_orders; replacement public.payment_orders;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if request_id is null or previous_request_id is null or request_id = previous_request_id then
    raise exception 'A new checkout request is required.';
  end if;
  perform 1 from public.carts where id = target_cart_id and user_id = owner_id and expires_at > now() for update;
  if not found then raise exception 'An active owned cart is required.'; end if;
  select * into previous from public.payment_orders where request_key = previous_request_id
    and customer_user_id = owner_id and created_by = owner_id and cart_id = target_cart_id
    and is_live_checkout and checkout_provider = 'easebuzz' for update;
  if not found or previous.easebuzz_txnid is distinct from expected_txnid then
    raise exception 'Previous checkout does not match.';
  end if;
  select * into replacement from public.payment_orders where easebuzz_previous_order_id = previous.id;
  if found then
    if replacement.request_key is distinct from request_id or previous.status <> 'cancelled'
      or previous.easebuzz_payment_id is not null then
      raise exception 'Previous checkout already has a replacement or needs review.';
    end if;
    return replacement;
  end if;
  if previous.status <> 'link_created' or previous.expires_at <= now() or previous.easebuzz_payment_id is not null
    or previous.paid_at is not null or previous.easebuzz_txnid is null then
    raise exception 'Previous payment needs verification; do not pay again.';
  end if;
  if exists(select 1 from public.payment_orders where created_by = owner_id and request_key = request_id) then
    raise exception 'Replacement request already belongs to another checkout.';
  end if;
  update public.payment_orders set status = 'cancelled', provider_claimed_at = null, updated_at = now()
    where id = previous.id;
  replacement := public.prepare_easebuzz_live_checkout(target_cart_id, owner_id, request_id);
  if replacement.status <> 'creating_link' or replacement.provider_claimed_at is not null
    or replacement.total_paise is distinct from previous.total_paise
    or replacement.currency is distinct from previous.currency
    or replacement.delivery_details is distinct from previous.delivery_details
    or replacement.delivery_pincode is distinct from previous.delivery_pincode
    or replacement.welcome_coupon_id is distinct from previous.welcome_coupon_id
    or replacement.campaign_coupon_id is distinct from previous.campaign_coupon_id
    or exists (
      (select product_id, variant_id, quantity, unit_price_paise from public.payment_order_items where order_id = previous.id
       except select product_id, variant_id, quantity, unit_price_paise from public.payment_order_items where order_id = replacement.id)
      union all
      (select product_id, variant_id, quantity, unit_price_paise from public.payment_order_items where order_id = replacement.id
       except select product_id, variant_id, quantity, unit_price_paise from public.payment_order_items where order_id = previous.id)
    ) then
    raise exception 'Your cart or order details changed. Contact Luvia before paying again.';
  end if;
  update public.payment_orders set easebuzz_previous_order_id = previous.id
    where id = replacement.id returning * into replacement;
  return replacement;
end;
$$;
revoke all on function public.replace_cancelled_easebuzz_checkout(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.replace_cancelled_easebuzz_checkout(uuid,uuid,uuid,uuid,text) to service_role;

alter function public.settle_provider_live_checkout(uuid,text,text,bigint,text)
  rename to settle_provider_live_checkout_before_easebuzz_retry;
revoke all on function public.settle_provider_live_checkout_before_easebuzz_retry(uuid,text,text,bigint,text)
  from public, anon, authenticated, service_role;

create function public.settle_provider_live_checkout(
  p_order_id uuid, p_provider text, payment_id text, amount_paise bigint, payment_currency text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare target public.payment_orders; locked_cart_id uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  if p_provider = 'easebuzz' then
    select cart_id into locked_cart_id from public.payment_orders where id = p_order_id;
    perform 1 from public.carts where id = locked_cart_id for update;
    select * into target from public.payment_orders
      where id = p_order_id and is_live_checkout and checkout_provider = 'easebuzz' for update;
    if found and target.easebuzz_previous_order_id is not null and target.status <> 'paid'
      and exists (
        with recursive ancestors as (
          select o.id, o.easebuzz_previous_order_id, o.status from public.payment_orders o
            where o.id = target.easebuzz_previous_order_id
          union
          select o.id, o.easebuzz_previous_order_id, o.status from public.payment_orders o
            join ancestors a on o.id = a.easebuzz_previous_order_id
        )
        select 1 from ancestors where status in ('paid', 'review_required')
      ) then
      if payment_id is null or payment_id !~ '^[A-Za-z0-9_-]{1,64}$' or target.easebuzz_txnid is null
        or target.total_paise is distinct from amount_paise or target.currency is distinct from payment_currency
        or (target.easebuzz_payment_id is not null and target.easebuzz_payment_id is distinct from payment_id) then
        raise exception 'Live order not found or invalid payment.';
      end if;
      update public.payment_orders set status = 'review_required', easebuzz_payment_id = payment_id, updated_at = now()
        where id = target.id;
      return jsonb_build_object('status', 'review_required', 'reference', target.reference);
    end if;
  end if;
  return public.settle_provider_live_checkout_before_easebuzz_retry(p_order_id, p_provider, payment_id, amount_paise, payment_currency);
end;
$$;
revoke all on function public.settle_provider_live_checkout(uuid,text,text,bigint,text) from public, anon, authenticated;
grant execute on function public.settle_provider_live_checkout(uuid,text,text,bigint,text) to service_role;
