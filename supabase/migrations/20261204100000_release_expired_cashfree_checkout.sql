-- Lets the backend release an expired Cashfree checkout after it has independently
-- verified with Cashfree that the order closed without a successful or pending payment.
-- A late payment on a released order still settles to review_required.
create function public.release_cashfree_live_checkout(p_order_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare target public.payment_orders; locked_cart_id uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Backend access required.'; end if;
  select o.cart_id into locked_cart_id from public.payment_orders o where o.id = p_order_id;
  perform 1 from public.carts where id = locked_cart_id for update;
  select * into target from public.payment_orders where id = p_order_id for update;
  if not found or not target.is_live_checkout or target.checkout_provider is distinct from 'cashfree'
    or target.status not in ('expired', 'link_created') or target.expires_at > now() - interval '10 minutes'
    or target.cashfree_order_id is null or target.cashfree_payment_id is not null or target.paid_at is not null then
    return false;
  end if;
  update public.payment_orders set status = 'cancelled', provider_claimed_at = null, updated_at = now()
    where id = target.id;
  return true;
end;
$$;
revoke all on function public.release_cashfree_live_checkout(uuid) from public, anon, authenticated;
grant execute on function public.release_cashfree_live_checkout(uuid) to service_role;
