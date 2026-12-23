create or replace function public.list_product_patterns(page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if page_offset is null or page_offset < 0 then raise exception 'Invalid pattern library offset.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(pattern) order by pattern.updated_at desc, pattern.product_id)
    from (
      select p.product_id, product.name as product_name, p.revision, p.filename, p.updated_at,
        octet_length(p.content) as size, p.pdf_filename, octet_length(p.pdf_content) as pdf_size, p.language
      from public.product_patterns p join public.products product on product.id = p.product_id
      order by p.updated_at desc, p.product_id limit 500 offset page_offset
    ) pattern), '[]'::jsonb);
end $$;

revoke all on function public.list_product_patterns(integer) from public, anon;
grant execute on function public.list_product_patterns(integer) to authenticated;
notify pgrst, 'reload schema';
