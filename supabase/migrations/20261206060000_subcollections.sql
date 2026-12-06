create table public.subcollections (
  id uuid primary key default gen_random_uuid(),
  parent_name text not null references public.categories(name) on update cascade on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  description text not null check (char_length(btrim(description)) between 1 and 2000),
  visible boolean not null default false,
  cover_image_url text not null default '' check (cover_image_url = '' or
    cover_image_url ~ '^https://images[.]luviacreations[.]com/products/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+[.]webp$'),
  meta_title text not null default '',
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array')
);

create table public.subcollection_products (
  subcollection_id uuid not null references public.subcollections(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  primary key (subcollection_id, product_id)
);

alter table public.subcollections enable row level security;
alter table public.subcollection_products enable row level security;
create policy "Read visible subcollections" on public.subcollections for select using (
  visible and exists (select 1 from public.categories c where c.name = parent_name and c.visible)
);
create policy "Admins read all subcollections" on public.subcollections for select to authenticated
  using (public.is_catalogue_admin());
create policy "Read public subcollection products" on public.subcollection_products for select using (
  exists (select 1 from public.subcollections s
    join public.categories c on c.name = s.parent_name
    join public.products p on p.id = subcollection_products.product_id
    where s.id = subcollection_id and s.visible and c.visible and p.published and p.category = s.parent_name)
);
create policy "Admins read all subcollection products" on public.subcollection_products for select to authenticated
  using (public.is_catalogue_admin());
grant select on public.subcollections, public.subcollection_products to anon, authenticated;

create function public.save_subcollection(
  collection_id uuid, parent_name text, collection_slug text, collection_title text,
  collection_description text, show_collection boolean, selected_product_ids uuid[], collection_cover_image text
) returns text language plpgsql security definer set search_path = '' as $$
declare saved_id uuid; current_row public.subcollections; previous_cover text := '';
begin
  if not public.is_catalogue_admin() then raise exception 'Catalogue administrator access is required.'; end if;
  perform pg_advisory_xact_lock(2026120606);
  if parent_name is null or collection_slug is null or collection_title is null or collection_description is null
    or show_collection is null or selected_product_ids is null or collection_cover_image is null
    or collection_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(collection_slug) > 80
    or char_length(btrim(collection_title)) not between 2 and 80
    or char_length(btrim(collection_description)) not between 1 and 2000
    or cardinality(regexp_split_to_array(btrim(collection_description), '\s+')) > 90 then
    raise exception 'A valid URL slug, title and description of up to 90 words are required.';
  end if;
  if not exists (select 1 from public.categories c where c.name = parent_name and not c.is_seasonal) then
    raise exception 'Choose an existing regular parent category.';
  end if;
  if exists (select 1 from public.categories c where
    trim(both '-' from regexp_replace(lower(btrim(c.name)), '[^[:alnum:]]+', '-', 'g')) = collection_slug) then
    raise exception 'This URL is already used by a category.';
  end if;
  if exists (select 1 from unnest(selected_product_ids) selected(id)
    where not exists (select 1 from public.products p where p.id = selected.id and p.category = parent_name)) then
    raise exception 'All selected products must belong to the parent category.';
  end if;
  if collection_id is null then
    insert into public.subcollections(parent_name, slug, title, description, visible, cover_image_url)
      values (parent_name, collection_slug, btrim(collection_title), btrim(collection_description), show_collection, collection_cover_image)
      returning id into saved_id;
  else
    select * into current_row from public.subcollections s where s.id = collection_id for update;
    if not found then raise exception 'Sub-collection was not found.'; end if;
    if current_row.parent_name <> parent_name or current_row.slug <> collection_slug then
      raise exception 'The parent and URL of an existing sub-collection cannot be changed.';
    end if;
    previous_cover := current_row.cover_image_url;
    update public.subcollections s set title = btrim(collection_title), description = btrim(collection_description),
      visible = show_collection, cover_image_url = collection_cover_image,
      meta_title = case when current_row.title = btrim(collection_title) then current_row.meta_title else '' end
      where s.id = collection_id;
    saved_id := collection_id;
    delete from public.subcollection_products sp where sp.subcollection_id = saved_id;
  end if;
  insert into public.subcollection_products(subcollection_id, product_id)
    select saved_id, selected.id from (select distinct unnest(selected_product_ids) as id) selected;
  return previous_cover;
end;
$$;
revoke all on function public.save_subcollection(uuid, text, text, text, text, boolean, uuid[], text) from public;
grant execute on function public.save_subcollection(uuid, text, text, text, text, boolean, uuid[], text) to authenticated;

create function public.prevent_subcollection_url_collision() returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(2026120606);
  if exists (select 1 from public.subcollections s where s.slug =
    trim(both '-' from regexp_replace(lower(btrim(new.name)), '[^[:alnum:]]+', '-', 'g'))) then
    raise exception 'A sub-collection already uses this category URL.';
  end if;
  return new;
end;
$$;
create trigger prevent_subcollection_url_collision before insert or update of name on public.categories
  for each row execute function public.prevent_subcollection_url_collision();

insert into public.subcollections(parent_name, slug, title, description, visible, meta_title, questions) values
('Hair Accessories', 'crochet-gajra', 'Crochet Gajra',
 'Explore handmade crochet gajras for buns and festive hairstyles. Compare the floral designs, available colours and listed dimensions before choosing.',
 true, 'Crochet Gajra for Hair | Luvia',
 '[["How do I style a crochet gajra?","Arrange it around a bun or alongside a braid and secure it with suitable hair pins. Check the individual design and its attachment before styling."],["Are colours and sizes the same for every gajra?","No. See each product for its available options and dimensions, and contact Luvia if a detail is missing."]]'::jsonb),
('Hair Accessories', 'crochet-scrunchies', 'Crochet Scrunchies',
 'Find handmade crochet scrunchies in different colours for everyday ponytails, buns and small gifts. Open a design to check its current options and care.',
 true, 'Crochet Scrunchies | Luvia',
 '[["Which colours are available?","Colours vary by design. Open a scrunchie to see its current options and availability."],["How should I care for a crochet scrunchie?","Follow the care instructions on the individual product page; contact Luvia if no instructions are listed."]]'::jsonb),
('Charms & Keychains', 'crochet-keychains', 'Crochet Keychains',
 'Browse handmade crochet keychains, from small motifs to playful designs. Check the product details for the attachment and available options.',
 true, 'Crochet Keychains | Luvia',
 '[["Can these be used on bags as well as keys?","Uses and attachments vary. Check the description and photos of the individual charm before ordering."],["Can I request a different colour?","Customisation may be possible for some designs. Contact Luvia to confirm the colour, price and timing before ordering."]]'::jsonb);

insert into public.subcollection_products(subcollection_id, product_id)
select s.id, p.id from public.subcollections s join public.products p on p.category = s.parent_name
where lower(coalesce(p.public_slug, '') || ' ' || coalesce(nullif(p.card_name, ''), p.name)) like
  '%' || case s.slug when 'crochet-gajra' then 'gajra' when 'crochet-scrunchies' then 'scrunchie' else 'keychain' end || '%';

create trigger request_site_rebuild after insert or update or delete on public.subcollections
  for each statement execute function public.request_site_rebuild();
create trigger request_site_rebuild after insert or update or delete on public.subcollection_products
  for each statement execute function public.request_site_rebuild();
