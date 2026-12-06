create function public.valid_product_faq(value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(value) <> 'array' then false
    when jsonb_array_length(value) > 10 then false
    else not exists (
      select 1 from jsonb_array_elements(value) item
      where jsonb_typeof(item) <> 'object'
        or jsonb_typeof(item->'question') is distinct from 'string'
        or jsonb_typeof(item->'answer') is distinct from 'string'
        or length(btrim(item->>'question')) not between 1 and 300
        or length(btrim(item->>'answer')) not between 1 and 1000
    )
  end
$$;

alter table public.products
  add column custom_faq jsonb not null default '[]'::jsonb,
  add constraint products_custom_faq_valid check (public.valid_product_faq(custom_faq));
