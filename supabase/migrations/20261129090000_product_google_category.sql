alter table public.products
  add column google_product_category text
    check (google_product_category is null or google_product_category ~ '^[0-9]{1,10}$');

create function public.clear_stale_google_product_category()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.name is distinct from old.name
    or new.category is distinct from old.category
    or new.description is distinct from old.description
    or new.materials is distinct from old.materials
    or new.included_items is distinct from old.included_items then
    new.google_product_category := null;
  end if;
  return new;
end;
$$;

create trigger clear_stale_google_product_category
  before update on public.products
  for each row execute function public.clear_stale_google_product_category();
