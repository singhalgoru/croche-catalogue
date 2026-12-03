create table public.hamper_drafts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 600),
  packaging_label text not null default '' check (char_length(packaging_label) <= 80),
  packaging_price integer not null default 0 check (packaging_price between 0 and 1000000),
  discount_percent integer not null default 0 check (discount_percent between 0 and 100),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.hamper_drafts enable row level security;
create policy "Verified admins can read hamper drafts" on public.hamper_drafts
  for select to authenticated using (public.is_catalogue_admin());
revoke all on public.hamper_drafts from public, anon, authenticated;
grant select on public.hamper_drafts to authenticated;
grant all on public.hamper_drafts to service_role;

create function public.save_hamper_draft(
  p_id uuid, p_revision integer, p_name text, p_description text,
  p_packaging_label text, p_packaging_price integer, p_discount_percent integer, p_items jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  result public.hamper_drafts;
  item jsonb;
  variant uuid;
  seen uuid[] := '{}';
begin
  if not coalesce(public.is_catalogue_admin(), false) then
    raise exception 'Verified admin access required.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100
    or p_description is null or char_length(p_description) > 600
    or p_packaging_label is null or char_length(p_packaging_label) > 80
    or p_packaging_price is null or p_packaging_price not between 0 and 1000000
    or p_discount_percent is null or p_discount_percent not between 0 and 100
    or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid hamper draft.';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'A hamper can contain at most 50 variants.'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) <> 'object'
      or jsonb_typeof(item->'variantId') is distinct from 'string'
      or (item->>'variantId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(item->'quantity') is distinct from 'number'
      or (item->>'quantity') !~ '^([1-9]|[1-9][0-9])$' then
      raise exception 'Invalid hamper item.';
    end if;
    variant := (item->>'variantId')::uuid;
    if variant = any(seen) then raise exception 'Each variant may appear only once.'; end if;
    if not exists(select 1 from public.product_variants where id = variant) then
      raise exception 'A selected variant no longer exists.';
    end if;
    seen := array_append(seen, variant);
  end loop;
  if p_id is null then
    if p_revision is not null then raise exception 'Invalid draft revision.'; end if;
    insert into public.hamper_drafts(name, description, packaging_label, packaging_price, discount_percent, items)
      values (btrim(p_name), btrim(p_description), btrim(p_packaging_label), p_packaging_price, p_discount_percent, p_items)
      returning * into result;
  else
    update public.hamper_drafts set name=btrim(p_name), description=btrim(p_description),
      packaging_label=btrim(p_packaging_label), packaging_price=p_packaging_price,
      discount_percent=p_discount_percent, items=p_items, revision=revision+1, updated_at=now()
      where id=p_id and revision=p_revision returning * into result;
    if not found then raise exception 'This draft changed or was removed. Reload it before saving.'; end if;
  end if;
  return to_jsonb(result);
end $$;
revoke all on function public.save_hamper_draft(uuid,integer,text,text,text,integer,integer,jsonb) from public, anon;
grant execute on function public.save_hamper_draft(uuid,integer,text,text,text,integer,integer,jsonb) to authenticated;
