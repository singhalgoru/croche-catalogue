create function public.update_variant_inventory(
  target_variant_id uuid,
  expected_quantity integer,
  expected_in_stock boolean,
  new_quantity integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_product_id uuid;
  current_quantity integer;
  current_in_stock boolean;
  reserved bigint;
  next_in_stock boolean;
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required to update inventory.' using errcode = '42501';
  end if;
  if expected_quantity is null or expected_quantity < 0 or expected_in_stock is null
    or new_quantity is null or new_quantity < 0 then
    raise exception 'Inventory quantities must be non-negative whole numbers.' using errcode = '22023';
  end if;

  select p.id into target_product_id
  from public.products p join public.product_variants v on v.product_id = p.id
  where v.id = target_variant_id for update of p;
  if not found then
    raise exception 'The product variant no longer exists.';
  end if;
  select available_quantity, in_stock into current_quantity, current_in_stock
  from public.product_variants
  where id = target_variant_id and product_id = target_product_id for update;
  if not found then
    raise exception 'The product variant no longer exists.';
  end if;
  if current_quantity is distinct from expected_quantity or current_in_stock is distinct from expected_in_stock then
    raise exception 'Stock changed since you started editing. Reload the latest inventory and try again.';
  end if;

  select coalesce(sum(i.quantity), 0) into reserved
  from public.payment_order_items i join public.payment_orders o on o.id = i.order_id
  where i.variant_id = target_variant_id and not o.is_test_checkout
    and o.status in ('creating_link', 'link_created') and o.expires_at > now();
  if new_quantity < reserved then
    raise exception '% item(s) are reserved for active payments. Stock cannot be reduced below this quantity.', reserved;
  end if;
  next_in_stock := new_quantity > 0 and (current_in_stock or current_quantity = 0);
  update public.product_variants
  set available_quantity = new_quantity, in_stock = next_in_stock, updated_at = now()
  where id = target_variant_id;
  update public.products
  set in_stock = exists (
    select 1 from public.product_variants
    where product_id = target_product_id and in_stock and available_quantity > 0
  ), updated_at = now()
  where id = target_product_id;
end;
$$;
revoke all on function public.update_variant_inventory(uuid, integer, boolean, integer) from public, anon;
grant execute on function public.update_variant_inventory(uuid, integer, boolean, integer) to authenticated;
