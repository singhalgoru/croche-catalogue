create table public.admin_image_folders (
  image_path text primary key,
  folder text not null check (char_length(folder) <= 240
    and folder ~ '^[a-z0-9][a-z0-9_-]{0,59}(/[a-z0-9][a-z0-9_-]{0,59})*$'),
  updated_at timestamptz not null default now()
);

alter table public.admin_image_folders enable row level security;
revoke all on public.admin_image_folders from anon, authenticated;
grant select on public.admin_image_folders to authenticated;
grant all on public.admin_image_folders to service_role;
create policy "Admins can inspect image folders" on public.admin_image_folders
  for select to authenticated using (public.is_catalogue_admin());

create function public.organize_admin_image_assets(p_image_paths text[], p_folder text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare path_count integer;
begin
  if not public.is_catalogue_admin() then
    raise exception 'Verified admin access required.';
  end if;
  if p_folder is null or char_length(p_folder) > 240
    or p_folder !~ '^[a-z0-9][a-z0-9_-]{0,59}(/[a-z0-9][a-z0-9_-]{0,59})*$' then
    raise exception 'Invalid folder name.';
  end if;
  path_count := cardinality(p_image_paths);
  if path_count is null or path_count < 1 or path_count > 100
    or (select count(distinct path) from unnest(p_image_paths) as paths(path)) <> path_count then
    raise exception 'Select between 1 and 100 distinct images.';
  end if;
  if exists (
    select 1 from unnest(p_image_paths) as paths(path)
    where not exists (select 1 from public.admin_image_assets a where a.image_path = path)
      and not exists (select 1 from public.products p where p.image_path = path)
      and not exists (select 1 from public.product_variants v where v.image_path = path)
      and not exists (select 1 from public.product_variant_images g where g.image_path = path)
  ) then
    raise exception 'An image was not found in the library or catalogue.';
  end if;
  insert into public.admin_image_folders (image_path, folder, updated_at)
    select path, p_folder, now() from unnest(p_image_paths) as paths(path)
    on conflict (image_path) do update set folder = excluded.folder, updated_at = excluded.updated_at;
  return path_count;
end;
$$;
revoke all on function public.organize_admin_image_assets(text[], text) from public, anon;
grant execute on function public.organize_admin_image_assets(text[], text) to authenticated;
