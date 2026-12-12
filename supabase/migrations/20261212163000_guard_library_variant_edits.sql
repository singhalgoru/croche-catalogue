alter function public.save_product_variant_edits(uuid, jsonb) rename to save_product_variant_edits_internal;
revoke all on function public.save_product_variant_edits_internal(uuid, jsonb) from public, anon, authenticated;

create function public.save_product_variant_edits(p_product_id uuid, p_edits jsonb)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  edit jsonb;
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_product_id is null or jsonb_typeof(p_edits) is distinct from 'array'
    or jsonb_array_length(p_edits) = 0 then
    raise exception 'Choose at least one variant to update.' using errcode = '22023';
  end if;
  for edit in select value from jsonb_array_elements(p_edits)
    where value ? 'library_image_path' order by value->>'library_image_path'
  loop
    if jsonb_typeof(edit->'library_image_path') is distinct from 'string'
      or edit->>'library_image_path' is distinct from edit->>'image_path' then
      raise exception 'The selected library image is no longer available.';
    end if;
    perform 1 from public.admin_image_assets
      where image_path = edit->>'library_image_path' and image_url = edit->>'image_url'
      for share;
    if not found then raise exception 'The selected library image is no longer available.'; end if;
  end loop;
  return public.save_product_variant_edits_internal(p_product_id, p_edits);
end;
$$;
revoke all on function public.save_product_variant_edits(uuid, jsonb) from public, anon;
grant execute on function public.save_product_variant_edits(uuid, jsonb) to authenticated;
