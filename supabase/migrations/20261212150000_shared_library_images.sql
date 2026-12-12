alter table public.products add column library_image_path text
  references public.admin_image_assets(image_path) on update restrict on delete restrict;
alter table public.product_variants add column library_image_path text
  references public.admin_image_assets(image_path) on update restrict on delete restrict;
alter table public.product_variant_images add column library_image_path text
  references public.admin_image_assets(image_path) on update restrict on delete restrict;

create function public.set_product_library_image()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  registered_url text;
  requested_library_image text := new.library_image_path;
begin
  select a.image_path, a.image_url into new.library_image_path, registered_url
    from public.admin_image_assets a where a.image_path = new.image_path for share;
  if tg_op = 'INSERT' and requested_library_image is not null
    and (new.library_image_path is null or requested_library_image <> new.image_path) then
    raise exception 'The selected library image is no longer available.';
  end if;
  if new.library_image_path is not null and new.image_url is distinct from registered_url then
    raise exception 'The library image path and URL do not match.';
  end if;
  return new;
end;
$$;
revoke all on function public.set_product_library_image() from public, anon, authenticated;

create trigger set_product_library_image before insert or update of image_path, image_url, library_image_path
  on public.products for each row execute function public.set_product_library_image();
create trigger set_product_library_image before insert or update of image_path, image_url, library_image_path
  on public.product_variants for each row execute function public.set_product_library_image();
create trigger set_product_library_image before insert or update of image_path, image_url, library_image_path
  on public.product_variant_images for each row execute function public.set_product_library_image();

do $$
begin
  if exists (select 1 from public.products p join public.admin_image_assets a on a.image_path = p.image_path) then
    update public.products p set library_image_path = a.image_path
      from public.admin_image_assets a where a.image_path = p.image_path;
  end if;
  if exists (select 1 from public.product_variants v join public.admin_image_assets a on a.image_path = v.image_path) then
    update public.product_variants v set library_image_path = a.image_path
      from public.admin_image_assets a where a.image_path = v.image_path;
  end if;
  if exists (select 1 from public.product_variant_images g join public.admin_image_assets a on a.image_path = g.image_path) then
    update public.product_variant_images g set library_image_path = a.image_path
      from public.admin_image_assets a where a.image_path = g.image_path;
  end if;
end;
$$;

alter table public.products drop constraint products_image_path_key;
alter table public.product_variants drop constraint product_variants_image_path_key;
alter table public.product_variant_images drop constraint product_variant_images_image_path_key;
create unique index products_unshared_image_path_key on public.products(image_path) where library_image_path is null;
create unique index product_variants_unshared_image_path_key on public.product_variants(image_path) where library_image_path is null;
create unique index product_variant_images_unshared_image_path_key on public.product_variant_images(image_path) where library_image_path is null;
create index products_library_image_path_idx on public.products(library_image_path) where library_image_path is not null;
create index product_variants_library_image_path_idx on public.product_variants(library_image_path) where library_image_path is not null;
create index product_variant_images_library_image_path_idx on public.product_variant_images(library_image_path) where library_image_path is not null;
