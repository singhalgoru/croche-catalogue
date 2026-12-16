alter table public.instagram_product_overrides
  alter column product_id drop not null,
  add column category_name text references public.categories(name) on update cascade on delete cascade,
  add constraint instagram_override_one_destination check ((product_id is null) <> (category_name is null));

create function public.set_instagram_destination_override(p_media_id text, p_product_id uuid, p_category_name text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_media_id is null or p_media_id !~ '^[0-9]{1,30}$' or (p_product_id is not null and p_category_name is not null) then
    raise exception 'Invalid Instagram destination.' using errcode = '22023';
  end if;
  if p_product_id is null and p_category_name is null then
    delete from public.instagram_product_overrides where media_id = p_media_id;
    return true;
  end if;
  if not exists (
    select 1 from public.instagram_feed_cache c, lateral jsonb_array_elements(c.posts) post
    where c.id and post->>'id' = p_media_id and post->>'mediaType' in ('VIDEO', 'IMAGE', 'CAROUSEL_ALBUM')
  ) then
    raise exception 'Choose a recent Instagram post from the feed.' using errcode = '22023';
  end if;
  if p_product_id is not null and not exists (
    select 1 from public.products p where p.id = p_product_id and p.published and p.published_at <= now()
      and exists (select 1 from public.product_variants v where v.product_id = p.id and v.in_stock and v.available_quantity > 0)
  ) then
    raise exception 'Choose a published, in-stock product.' using errcode = '22023';
  end if;
  if p_category_name is not null and not exists (
    select 1 from public.categories c where c.name = p_category_name and c.visible
  ) then
    raise exception 'Choose a visible collection.' using errcode = '22023';
  end if;
  insert into public.instagram_product_overrides (media_id, product_id, category_name)
  values (p_media_id, p_product_id, p_category_name)
  on conflict (media_id) do update set product_id = excluded.product_id,
    category_name = excluded.category_name, updated_at = now();
  return true;
end;
$$;
revoke all on function public.set_instagram_destination_override(text, uuid, text) from public, anon;
grant execute on function public.set_instagram_destination_override(text, uuid, text) to authenticated;

create or replace function public.set_instagram_product_override(p_media_id text, p_product_id uuid)
returns boolean language sql security definer set search_path = ''
as $$
  select public.set_instagram_destination_override(p_media_id, p_product_id, null);
$$;
