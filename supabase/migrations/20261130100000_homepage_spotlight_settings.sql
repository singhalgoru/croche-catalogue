create table public.homepage_spotlight_settings (
  id boolean primary key default true check (id),
  product_id uuid,
  eyebrow text check (eyebrow is null or length(eyebrow) between 1 and 80),
  heading text check (heading is null or length(heading) between 1 and 100),
  description text check (description is null or length(description) between 1 and 600),
  link_label text check (link_label is null or length(link_label) between 1 and 40),
  updated_at timestamptz not null default now()
);

insert into public.homepage_spotlight_settings (id) values (true);

alter table public.homepage_spotlight_settings enable row level security;
revoke all on public.homepage_spotlight_settings from public, anon, authenticated;
grant select (id, product_id, eyebrow, heading, description, link_label)
  on public.homepage_spotlight_settings to anon, authenticated;
grant all on public.homepage_spotlight_settings to service_role;
create policy homepage_spotlight_public_read on public.homepage_spotlight_settings
  for select using (true);

create trigger audit_homepage_spotlight_changes
after insert or update or delete on public.homepage_spotlight_settings
for each row execute function public.audit_catalogue_change();

create trigger request_site_rebuild
after update on public.homepage_spotlight_settings
for each statement execute function public.request_site_rebuild();

create function public.update_homepage_spotlight(
  p_product_id uuid, p_eyebrow text, p_heading text, p_description text, p_link_label text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eyebrow text := nullif(btrim(p_eyebrow), '');
  v_heading text := nullif(btrim(p_heading), '');
  v_description text := nullif(btrim(p_description), '');
  v_link_label text := nullif(btrim(p_link_label), '');
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified catalogue admin access is required.' using errcode = '42501';
  end if;
  if length(v_eyebrow) > 80 or length(v_heading) > 100
    or length(v_description) > 600 or length(v_link_label) > 40 then
    raise exception 'Spotlight wording exceeds its maximum length.' using errcode = '22023';
  end if;
  if p_product_id is not null and not exists (
    select 1 from public.products p
    where p.id = p_product_id and p.published and p.published_at <= now()
      and length(btrim(p.description)) > 0
      and exists (
        select 1 from public.product_variants v
        where v.product_id = p.id and v.in_stock and v.available_quantity > 0
          and coalesce(nullif(v.image_url, ''), nullif(p.image_url, '')) is not null
      )
  ) then
    raise exception 'Choose a published, in-stock product with a photo and description.' using errcode = '22023';
  end if;

  update public.homepage_spotlight_settings
  set product_id = p_product_id, eyebrow = v_eyebrow, heading = v_heading,
      description = v_description, link_label = v_link_label, updated_at = now()
  where id;
  if not found then raise exception 'Spotlight settings are not initialized.'; end if;
  return true;
end;
$$;

revoke all on function public.update_homepage_spotlight(uuid, text, text, text, text) from public, anon;
grant execute on function public.update_homepage_spotlight(uuid, text, text, text, text) to authenticated;
