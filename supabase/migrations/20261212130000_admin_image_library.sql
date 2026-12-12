create table public.admin_image_assets (
  id uuid primary key,
  folder text not null check (char_length(folder) <= 240
    and folder ~ '^[a-z0-9][a-z0-9_-]{0,59}(/[a-z0-9][a-z0-9_-]{0,59})*$'),
  filename text not null check (char_length(filename) between 1 and 255),
  image_path text not null unique,
  image_url text not null,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (image_path = 'r2:products/' || folder || '/' || uploaded_by::text || '/' || id::text)
);

create index admin_image_assets_folder_idx on public.admin_image_assets(folder, created_at desc);
alter table public.admin_image_assets enable row level security;
revoke all on public.admin_image_assets from anon, authenticated;
grant select on public.admin_image_assets to authenticated;
grant all on public.admin_image_assets to service_role;
create policy "Admins can inspect image assets" on public.admin_image_assets
  for select to authenticated using (public.is_catalogue_admin());

create function public.admin_image_usage(p_image_path text, p_image_url text)
returns table(kind text, location text)
language plpgsql security definer set search_path = '' as $$
declare needle text;
begin
  if not public.is_catalogue_admin() then
    raise exception 'Verified admin access required.';
  end if;
  if p_image_path is null or p_image_path = '' or p_image_url is null or p_image_url = '' then
    raise exception 'Image path and URL are required.';
  end if;
  if not exists (
    select 1 from public.admin_image_assets a where a.image_path = p_image_path and a.image_url = p_image_url
    union all select 1 from public.products p where p.image_path = p_image_path and p.image_url = p_image_url
    union all select 1 from public.product_variants v where v.image_path = p_image_path and v.image_url = p_image_url
    union all select 1 from public.product_variant_images g where g.image_path = p_image_path and g.image_url = p_image_url
  ) then
    raise exception 'Image not found in the library or catalogue.';
  end if;
  needle := case when p_image_path like 'r2:%' then substring(p_image_path from 4) else p_image_url end;
  return query
    select 'Product', p.name from public.products p where p.image_path = p_image_path
    union all
    select 'Variant', p.name || ' / ' || v.name
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.image_path = p_image_path
    union all
    select 'Gallery photo', p.name || ' / ' || v.name
      from public.product_variant_images g join public.product_variants v on v.id = g.variant_id
      join public.products p on p.id = v.product_id where g.image_path = p_image_path
    union all
    select 'Collection', c.name from public.categories c where c.cover_image_url = p_image_url
    union all
    select 'Subcollection', s.title from public.subcollections s where s.cover_image_url = p_image_url
    union all
    select 'Pinterest image', p.name || ' / ' || v.name
      from public.pinterest_variant_images i join public.product_variants v on v.id = i.variant_id
      join public.products p on p.id = v.product_id where i.image_path = p_image_path
    union all
    select 'Order', o.reference from public.payment_order_items i
      join public.payment_orders o on o.id = i.order_id where i.image_url = p_image_url
    union all
    select 'Cart', c.reference from public.cart_items i
      join public.carts c on c.id = i.cart_id where i.image_url = p_image_url
    union all
    select 'Saved product draft', d.id::text from public.product_drafts d
      where position(needle in d.payload::text) > 0
    union all
    select 'Social post', s.platform || ' / ' || s.id::text from public.marketing_social_posts s
      where position(needle in s.request::text) > 0
    union all
    select 'Marketing creation', m.draft_id::text from public.marketing_meta_creations m
      where position(needle in m.request::text) > 0
    union all
    select 'Marketing draft', d.id::text from public.marketing_campaign_drafts d
      where position(needle in d.brief::text) > 0 or position(needle in d.proposal::text) > 0;
end;
$$;
revoke all on function public.admin_image_usage(text, text) from public, anon;
grant execute on function public.admin_image_usage(text, text) to authenticated;
