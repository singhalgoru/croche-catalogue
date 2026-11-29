create or replace function public.validate_category_hotspots()
returns trigger language plpgsql set search_path = '' as $$
declare spot jsonb;
begin
  if tg_op = 'UPDATE' and new.cover_image_url is distinct from old.cover_image_url
    and new.image_hotspots = old.image_hotspots then
    new.image_hotspots := '[]'::jsonb;
  end if;
  if jsonb_typeof(new.image_hotspots) <> 'array' or jsonb_array_length(new.image_hotspots) > 6 then
    raise exception 'Use up to six product hotspots.';
  end if;
  if jsonb_array_length(new.image_hotspots) > 0 and new.cover_image_url = '' then
    raise exception 'Upload a category image before adding hotspots.';
  end if;
  for spot in select value from jsonb_array_elements(new.image_hotspots) loop
    if jsonb_typeof(spot) <> 'object' or jsonb_typeof(spot->'productId') is distinct from 'string'
      or jsonb_typeof(spot->'x') is distinct from 'number' or jsonb_typeof(spot->'y') is distinct from 'number' then
      raise exception 'Each hotspot needs a product and numeric coordinates.';
    end if;
    if (spot->>'x')::numeric not between 0 and 100 or (spot->>'y')::numeric not between 0 and 100 then
      raise exception 'Hotspot coordinates must be between 0 and 100.';
    end if;
    if not exists (
      select 1 from public.products p where p.id::text = spot->>'productId' and p.published
        and (not new.is_seasonal and p.category = new.name or new.is_seasonal and exists (
          select 1 from public.seasonal_category_products s where s.category_name = new.name and s.product_id = p.id))
    ) then raise exception 'Hotspots must link to published products in this category.'; end if;
    if spot ? 'variantId' and (jsonb_typeof(spot->'variantId') is distinct from 'string' or not exists (
      select 1 from public.product_variants v
      where v.id::text = spot->>'variantId' and v.product_id::text = spot->>'productId'
    )) then raise exception 'Hotspot variant must belong to its product.'; end if;
  end loop;
  return new;
end;
$$;
