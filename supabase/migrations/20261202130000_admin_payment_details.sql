alter function public.get_admin_live_orders(integer) rename to get_admin_live_orders_before_payment_details;
revoke all on function public.get_admin_live_orders_before_payment_details(integer) from public, anon, authenticated;

create function public.get_admin_live_orders(page_offset integer default 0)
returns jsonb language sql security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(entry || jsonb_build_object(
    'paymentProvider', case when o.status = 'paid' then o.checkout_provider else null end,
    'paymentReference', case when o.status = 'paid' then
      case o.checkout_provider when 'cashfree' then o.cashfree_payment_id
        when 'razorpay' then o.razorpay_payment_id else null end
      else null end
  ) order by position), '[]'::jsonb)
  from jsonb_array_elements(public.get_admin_live_orders_before_payment_details(page_offset))
    with ordinality as items(entry, position)
  join public.payment_orders o on o.id = (entry->>'id')::uuid;
$$;
revoke all on function public.get_admin_live_orders(integer) from public, anon;
grant execute on function public.get_admin_live_orders(integer) to authenticated;
