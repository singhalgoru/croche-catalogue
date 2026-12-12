begin;

alter table public.products disable trigger request_site_rebuild;
alter table public.product_variants disable trigger request_site_rebuild;
alter table public.product_variant_images disable trigger request_site_rebuild;

create temporary table image_sharing_fixture as
select gen_random_uuid() as image_id, user_id as admin_id
from public.catalogue_admins order by user_id limit 1;

insert into public.admin_image_assets(id, folder, filename, image_path, image_url, uploaded_by)
select image_id, 'sharing-test', 'fixture.webp',
  'r2:products/sharing-test/' || admin_id || '/' || image_id,
  'https://images.luviacreations.com/products/sharing-test/' || admin_id || '/' || image_id || '.webp',
  admin_id from image_sharing_fixture;

create temporary table image_sharing_insert_fixture (
  image_path text not null, image_url text not null, library_image_path text
);
create trigger set_product_library_image before insert or update of image_path, image_url, library_image_path
  on image_sharing_insert_fixture for each row execute function public.set_product_library_image();

do $$
declare
  table_name text;
  first_id uuid;
  second_id uuid;
  old_path text;
  old_url text;
  shared_path text;
  shared_url text;
  actual_path text;
  shared_count integer;
begin
  select a.image_path, a.image_url into shared_path, shared_url
    from public.admin_image_assets a join image_sharing_fixture f on a.id = f.image_id;
  if shared_path is null then raise exception 'A catalogue admin is required for the image-sharing fixture.'; end if;

  insert into image_sharing_insert_fixture values (shared_path, shared_url, shared_path);
  begin
    insert into image_sharing_insert_fixture values ('missing-path', 'https://example.test/missing.webp', 'missing-path');
    raise exception 'A missing selected library image was accepted.';
  exception when raise_exception then
    if sqlerrm <> 'The selected library image is no longer available.' then raise; end if;
  end;
  begin
    insert into image_sharing_insert_fixture values ('other-path', shared_url, shared_path);
    raise exception 'A different selected library image was accepted.';
  exception when raise_exception then
    if sqlerrm <> 'The selected library image is no longer available.' then raise; end if;
  end;

  foreach table_name in array array['products', 'product_variants', 'product_variant_images'] loop
    execute format('select id, image_path, image_url from public.%I where library_image_path is null order by id limit 1', table_name)
      into first_id, old_path, old_url;
    execute format('select id from public.%I where id <> $1 order by id limit 1', table_name) into second_id using first_id;
    if first_id is null or second_id is null then
      raise exception 'Two rows in % are required for the image-sharing fixture.', table_name;
    end if;

    execute format('update public.%I set image_path = $1, image_url = $2 where id = any($3)', table_name)
      using shared_path, shared_url, array[first_id, second_id];
    execute format('select count(*) from public.%I where id = any($1) and library_image_path = $2', table_name)
      into shared_count using array[first_id, second_id], shared_path;
    if shared_count <> 2 then raise exception 'Library image could not be shared in %.', table_name; end if;

    begin
      execute format('update public.%I set image_url = $1 where id = $2', table_name)
        using 'https://example.test/incorrect.webp', second_id;
      raise exception 'A mismatched library URL was accepted in %.', table_name;
    exception when raise_exception then
      if sqlerrm <> 'The library image path and URL do not match.' then raise; end if;
    end;

    execute format('update public.%I set image_path = $1, image_url = $2 where id = $3', table_name)
      using old_path, old_url, first_id;
    execute format('update public.%I set library_image_path = $1 where id = $2', table_name)
      using shared_path, first_id;
    execute format('select library_image_path from public.%I where id = $1', table_name)
      into actual_path using first_id;
    if actual_path is not null then raise exception 'A library reference was forged in %.', table_name; end if;

    begin
      execute format('update public.%I set image_path = $1, image_url = $2 where id = $3', table_name)
        using old_path, old_url, second_id;
      raise exception 'An unregistered image was shared in %.', table_name;
    exception when unique_violation then null;
    end;
  end loop;

  begin
    delete from public.admin_image_assets where image_path = shared_path;
    raise exception 'An image in use by products was deleted.';
  exception when foreign_key_violation or restrict_violation then null;
  end;
end;
$$;

rollback;
