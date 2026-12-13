alter table public.admin_image_assets add column status text not null default 'available'
  check (status in ('available', 'deleting', 'deleted'));

-- Retain tombstones so stale clients cannot attach an image after its files are deleted.
create function public.guard_deleted_library_image()
returns trigger language plpgsql security definer set search_path = '' as $$
declare asset record;
begin
  for asset in
    select a.id, a.status from public.admin_image_assets a
    where a.id in (
      select parts[1]::uuid from pg_catalog.regexp_matches(row_to_json(new)::text,
        '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'gi') as matches(parts)
    )
    order by a.id for share
  loop
    if asset.status <> 'available' then
      raise exception 'A referenced library image is being deleted or is no longer available.';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.guard_deleted_library_image() from public, anon, authenticated;

create trigger guard_deleted_library_image before insert or update on public.products
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.product_variants
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.product_variant_images
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.categories
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.subcollections
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.pinterest_variant_images
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.cart_items
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.payment_order_items
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.product_drafts
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.marketing_social_posts
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.marketing_meta_creations
  for each row execute function public.guard_deleted_library_image();
create trigger guard_deleted_library_image before insert or update on public.marketing_campaign_drafts
  for each row execute function public.guard_deleted_library_image();

create function public.begin_admin_image_delete(p_id uuid)
returns setof public.admin_image_assets language plpgsql security definer set search_path = '' as $$
declare asset public.admin_image_assets; needle text;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  select * into asset from public.admin_image_assets where id = p_id for update;
  if asset.id is null or asset.status = 'deleted' then
    raise exception 'The image is unavailable or already deleted.';
  end if;
  needle := asset.id::text;
  if exists (
    select 1 from public.products x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.product_variants x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.product_variant_images x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.categories x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.subcollections x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.pinterest_variant_images x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.cart_items x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.payment_order_items x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.product_drafts x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.marketing_social_posts x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.marketing_meta_creations x where position(needle in lower(row_to_json(x)::text)) > 0
    union all select 1 from public.marketing_campaign_drafts x where position(needle in lower(row_to_json(x)::text)) > 0
  ) then
    raise exception 'This image is still in use. Remove its recorded references before deleting it.';
  end if;
  return query update public.admin_image_assets set status = 'deleting'
    where id = p_id returning *;
end $$;
revoke all on function public.begin_admin_image_delete(uuid) from public, anon;
grant execute on function public.begin_admin_image_delete(uuid) to authenticated;

create function public.finish_admin_image_delete(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_image_assets set status = 'deleted' where id = p_id and status = 'deleting';
  return found;
end $$;
revoke all on function public.finish_admin_image_delete(uuid) from public, anon, authenticated;
grant execute on function public.finish_admin_image_delete(uuid) to service_role;
