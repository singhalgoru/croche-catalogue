create function public.get_test_account_sales_order_ids()
returns uuid[] language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_catalogue_admin() then
    raise exception 'Verified admin access required.';
  end if;
  return array(
    select o.payment_order_id
    from public.seller_orders o
    join public.payment_orders p on p.id = o.payment_order_id
    join public.customer_purchase_exclusions x on x.user_id = p.customer_user_id
  );
end;
$$;
revoke all on function public.get_test_account_sales_order_ids() from public, anon;
grant execute on function public.get_test_account_sales_order_ids() to authenticated;
