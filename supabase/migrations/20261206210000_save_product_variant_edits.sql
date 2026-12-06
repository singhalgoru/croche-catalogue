create function public.save_product_variant_edits(p_product_id uuid, p_edits jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  edit record;
  current_variant public.product_variants%rowtype;
  reserved bigint;
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_product_id is null or jsonb_typeof(p_edits) is distinct from 'array'
    or jsonb_array_length(p_edits) = 0 then
    raise exception 'Choose at least one variant to update.' using errcode = '22023';
  end if;

  perform 1 from public.products where id = p_product_id for update;
  if not found then raise exception 'The product no longer exists.'; end if;
  if (select count(*) from jsonb_array_elements(p_edits))
    <> (select count(distinct value->>'id') from jsonb_array_elements(p_edits)) then
    raise exception 'Each variant may only be updated once.' using errcode = '22023';
  end if;

  for edit in
    select * from jsonb_to_recordset(p_edits) as e(
      id uuid, expected_name text, expected_color text, expected_price integer,
      expected_in_stock boolean, expected_quantity integer, expected_image_path text,
      name text, color text, price integer, in_stock boolean, quantity integer,
      image_path text, image_url text
    ) order by id
  loop
    if edit.id is null or edit.expected_name is null or edit.expected_color is null
      or edit.expected_in_stock is null or edit.expected_quantity is null
      or edit.expected_image_path is null or edit.name is null
      or length(btrim(edit.name)) not between 1 and 60
      or edit.color is null or edit.color !~ '^#[0-9a-fA-F]{6}$'
      or edit.price < 0 or edit.in_stock is null or edit.quantity is null or edit.quantity < 0
      or edit.image_path is null or edit.image_url is null then
      raise exception 'Invalid variant details.' using errcode = '22023';
    end if;

    select * into current_variant from public.product_variants
    where id = edit.id and product_id = p_product_id for update;
    if not found then raise exception 'A variant no longer exists. Reload the product.'; end if;
    if current_variant.name is distinct from edit.expected_name
      or current_variant.color is distinct from edit.expected_color
      or current_variant.price is distinct from edit.expected_price
      or current_variant.in_stock is distinct from edit.expected_in_stock
      or current_variant.available_quantity is distinct from edit.expected_quantity
      or current_variant.image_path is distinct from edit.expected_image_path then
      raise exception 'Variant "%" changed since editing started. Reload the product before saving.', current_variant.name;
    end if;

    select coalesce(sum(i.quantity), 0) into reserved
    from public.payment_order_items i join public.payment_orders o on o.id = i.order_id
    where i.variant_id = edit.id and not o.is_test_checkout
      and o.status in ('creating_link', 'link_created') and o.expires_at > now();
    if edit.quantity < reserved then
      raise exception '% item(s) of "%" are reserved for active payments.', reserved, current_variant.name;
    end if;

    update public.product_variants
    set name = btrim(edit.name), color = edit.color, price = edit.price,
      in_stock = edit.in_stock and edit.quantity > 0, available_quantity = edit.quantity,
      image_path = edit.image_path, image_url = edit.image_url, updated_at = now()
    where id = edit.id;
  end loop;

  update public.products p
  set color = primary_variant.color,
    image_path = primary_variant.image_path,
    image_url = primary_variant.image_url,
    in_stock = exists(select 1 from public.product_variants v
      where v.product_id = p_product_id and v.in_stock and v.available_quantity > 0),
    updated_at = now()
  from lateral (
    select v.color, v.image_path, v.image_url from public.product_variants v
    where v.product_id = p_product_id order by v.sort_order, v.id limit 1
  ) primary_variant
  where p.id = p_product_id;
  return true;
end;
$$;
revoke all on function public.save_product_variant_edits(uuid, jsonb) from public, anon;
grant execute on function public.save_product_variant_edits(uuid, jsonb) to authenticated;
