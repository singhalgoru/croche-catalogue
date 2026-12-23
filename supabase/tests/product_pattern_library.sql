begin;

create or replace function public.is_catalogue_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.jwt()->>'test_admin' = 'true', false) $$;

do $$ begin
  if has_function_privilege('anon', 'public.list_product_patterns(integer)', 'execute')
    or not has_function_privilege('authenticated', 'public.list_product_patterns(integer)', 'execute') then
    raise exception 'Pattern library privileges are incorrect.';
  end if;
end $$;

create temporary table library_pattern_fixture as select gen_random_uuid() product_id, user_id
  from public.catalogue_admins order by user_id limit 1;
grant select on library_pattern_fixture to authenticated;
do $$ begin
  if not exists(select 1 from library_pattern_fixture) then raise exception 'An admin fixture is required.'; end if;
end $$;
insert into public.products(id, name, category, description, color, image_path, image_url, created_by, published)
  select product_id, 'Library pattern fixture', 'Toys', 'Synthetic test-only pattern product.', '#f6c453',
    'test-pattern-' || product_id || '.webp', 'https://example.test/pattern.webp', user_id, false
  from library_pattern_fixture;
insert into public.product_patterns(product_id, revision, filename, content, pdf_filename, pdf_content, language, updated_at)
  select product_id, gen_random_uuid(), 'Fixture.docx', decode('504b0304','hex') || convert_to(repeat('word', 30), 'UTF8'),
    'Fixture.pdf', convert_to('%PDF-1.7 ' || repeat('pdf', 40), 'UTF8'), 'hi', now() + interval '1 day'
  from library_pattern_fixture;

set local role authenticated;
select set_config('request.jwt.claims', '{"test_admin":"false"}', true);
do $$ begin
  begin
    perform public.list_product_patterns(0);
    raise exception 'FAIL: unverified user read pattern metadata.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
end $$;
select set_config('request.jwt.claims', '{"test_admin":"true"}', true);
do $$
declare patterns jsonb; pattern jsonb;
begin
  patterns := public.list_product_patterns(0);
  select item into pattern from jsonb_array_elements(patterns) item
    where item->>'product_id' = (select product_id::text from library_pattern_fixture);
  if pattern is null or pattern->>'product_name' <> 'Library pattern fixture'
    or pattern->>'filename' <> 'Fixture.docx' or pattern->>'pdf_filename' <> 'Fixture.pdf'
    or pattern->>'language' <> 'hi' or (pattern->>'size')::integer <> 124
    or pattern ?| array['content', 'pdf_content', 'data', 'recipients', 'emails'] then
    raise exception 'FAIL: incorrect pattern library metadata or private content exposed.';
  end if;
  if public.list_product_patterns(2147483647) <> '[]'::jsonb then
    raise exception 'FAIL: pattern pagination did not end.';
  end if;
  begin
    perform public.list_product_patterns(-1);
    raise exception 'FAIL: invalid pattern offset accepted.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
end $$;
reset role;
delete from public.product_patterns where product_id = (select product_id from library_pattern_fixture);
set local role authenticated;
do $$ begin
  if exists(select 1 from jsonb_array_elements(public.list_product_patterns(0)) item
    where item->>'product_id' = (select product_id::text from library_pattern_fixture)) then
    raise exception 'Removed pattern remains in library.';
  end if;
end $$;
rollback;
