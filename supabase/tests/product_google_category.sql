begin;

do $$
declare
  product_id uuid;
  saved_category text;
begin
  select id into product_id from public.products limit 1;
  if product_id is null then raise exception 'A product is required for this test.'; end if;

  update public.products set google_product_category = '1259' where id = product_id;
  update public.products set updated_at = now() where id = product_id;
  select google_product_category into saved_category from public.products where id = product_id;
  if saved_category is distinct from '1259' then raise exception 'Unrelated updates cleared the reviewed category.'; end if;

  update public.products set description = coalesce(description, '') || ' Category test.' where id = product_id;
  select google_product_category into saved_category from public.products where id = product_id;
  if saved_category is not null then raise exception 'Changed product facts did not clear the reviewed category.'; end if;

  begin
    update public.products set google_product_category = 'not-a-number' where id = product_id;
    raise exception 'Invalid category ID was accepted.';
  exception when check_violation then
    null;
  end;
end;
$$;

rollback;
