create or replace function public.set_instagram_product_override(p_media_id text, p_product_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if p_media_id is null or p_media_id !~ '^[0-9]{1,30}$' then
    raise exception 'Invalid Instagram media ID.' using errcode = '22023';
  end if;
  if p_product_id is null then
    delete from public.instagram_product_overrides where media_id = p_media_id;
    return true;
  end if;
  if not exists (
    select 1 from public.instagram_feed_cache c,
      lateral jsonb_array_elements(c.posts) post
    where c.id and post->>'id' = p_media_id
      and post->>'mediaType' in ('VIDEO', 'IMAGE', 'CAROUSEL_ALBUM')
  ) then
    raise exception 'Choose a recent Instagram post from the feed.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.products p
    where p.id = p_product_id and p.published and p.published_at <= now()
      and exists (select 1 from public.product_variants v
        where v.product_id = p.id and v.in_stock and v.available_quantity > 0)
  ) then
    raise exception 'Choose a published, in-stock product.' using errcode = '22023';
  end if;
  insert into public.instagram_product_overrides (media_id, product_id)
  values (p_media_id, p_product_id)
  on conflict (media_id) do update set product_id = excluded.product_id, updated_at = now();
  return true;
end;
$$;
