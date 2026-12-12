begin;
create temporary table variant_edit_fixture as
select gen_random_uuid() admin_id, gen_random_uuid() session_id, gen_random_uuid() factor_id,
  gen_random_uuid() product_id, gen_random_uuid() variant_a, gen_random_uuid() variant_b, gen_random_uuid() order_id,
  gen_random_uuid() image_id;
grant select on variant_edit_fixture to authenticated;
insert into auth.users(id) select admin_id from variant_edit_fixture;
insert into public.catalogue_admins(user_id) select admin_id from variant_edit_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from variant_edit_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,admin_id,factor_id,'aal2',now(),now() from variant_edit_fixture;
update public.admin_security_settings set locked = false;
insert into public.products(id,name,category,description,color,image_path,image_url,created_by,published,published_at)
select product_id,'Variant fixture',(select name from public.categories where not is_seasonal limit 1),
  'Variant editing test fixture','#ffffff','fixture/main','https://example.test/main',admin_id,true,now()-interval '1 day'
from variant_edit_fixture;
insert into public.product_variants(id,product_id,name,color,image_path,image_url,in_stock,available_quantity,sort_order)
select variant_a,product_id,'First','#ffffff','fixture/first','https://example.test/first',true,5,0 from variant_edit_fixture
union all
select variant_b,product_id,'Second','#ffffff','fixture/second','https://example.test/second',true,4,1 from variant_edit_fixture;
insert into public.admin_image_assets(id, folder, filename, image_path, image_url, uploaded_by)
select image_id, 'variant-test', 'photo.webp',
  'r2:products/variant-test/' || admin_id || '/' || image_id,
  'https://example.test/variant-test/' || image_id || '.webp', admin_id from variant_edit_fixture;
insert into public.payment_orders(id,reference,request_key,created_by,customer_name,customer_contact,
  subtotal_paise,shipping_paise,total_paise,expires_at)
select order_id,'fixture-'||order_id,gen_random_uuid(),admin_id,'Test customer','+919876543210',
  200,0,200,now()+interval '1 hour' from variant_edit_fixture;
insert into public.payment_order_items(order_id,product_id,variant_id,product_name,variant_name,image_url,unit_price_paise,quantity)
select order_id,product_id,variant_b,'Variant fixture','Second','https://example.test/second',100,2 from variant_edit_fixture;

select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2',
  'session_id',session_id,'amr',jsonb_build_array(jsonb_build_object('method','totp',
  'timestamp',floor(extract(epoch from now())))))::text,true) from variant_edit_fixture;
set local role authenticated;
do $$
declare f record; changes jsonb; stale jsonb; item_index integer; denied boolean := false;
begin
  select * into f from variant_edit_fixture;
  select jsonb_agg(jsonb_build_object(
    'id',v.id,'expected_name',v.name,'expected_color',v.color,'expected_price',v.price,
    'expected_in_stock',v.in_stock,'expected_quantity',v.available_quantity,'expected_image_path',v.image_path,
    'name',v.name||' changed','color','#112233','price',123,'in_stock',v.in_stock,
    'quantity',v.available_quantity,'image_path',v.image_path,'image_url',v.image_url) order by v.id)
  into changes from public.product_variants v where v.product_id=f.product_id;
  if not public.save_product_variant_edits(f.product_id, changes) then raise exception 'Save not confirmed.'; end if;
  if (select count(*) from public.product_variants where product_id=f.product_id
    and name like '% changed' and price=123 and color='#112233') <> 2 then
    raise exception 'Both variant edits were not saved.';
  end if;
  if (select color from public.products where id=f.product_id) <> '#112233' then
    raise exception 'Product summary was not updated.';
  end if;

  select jsonb_agg(jsonb_build_object(
    'id',v.id,'expected_name',v.name,'expected_color',v.color,'expected_price',v.price,
    'expected_in_stock',v.in_stock,'expected_quantity',v.available_quantity,'expected_image_path',v.image_path,
    'name',v.name||' again','color',v.color,'price',v.price,'in_stock',v.in_stock,
    'quantity',v.available_quantity,'image_path',v.image_path,'image_url',v.image_url) order by v.id)
  into changes from public.product_variants v where v.product_id=f.product_id;
  stale := jsonb_set(changes, '{1,expected_quantity}', '999');
  begin perform public.save_product_variant_edits(f.product_id, stale);
  exception when others then denied := true; end;
  if not denied or exists(select 1 from public.product_variants where product_id=f.product_id and name like '% again') then
    raise exception 'Stale stock did not roll back the entire batch.';
  end if;
  select (position-1)::integer into item_index from jsonb_array_elements(changes) with ordinality item(value,position)
  where value->>'id'=f.variant_b::text;
  denied := false;
  begin perform public.save_product_variant_edits(f.product_id, jsonb_set(changes, array[item_index::text,'quantity'], '1'));
  exception when others then denied := true; end;
  if not denied or exists(select 1 from public.product_variants where product_id=f.product_id and name like '% again') then
    raise exception 'Reserved inventory did not roll back the entire batch.';
  end if;
  denied := false;
  begin perform public.save_product_variant_edits(f.product_id, jsonb_build_array(changes->0, changes->0));
  exception when invalid_parameter_value then denied := true; end;
  if not denied then raise exception 'Duplicate variant accepted.'; end if;

  -- Pricing and details must commit or roll back together.
  changes := jsonb_build_array((changes->0) || jsonb_build_object(
    'expected_pricing_inputs', '{}'::jsonb,
    'pricing_inputs', jsonb_build_object('materialCost', '80', 'shippingCost', '0')));
  if not public.save_product_variant_edits(f.product_id, changes) then raise exception 'Pricing save not confirmed.'; end if;
  if (select inputs from public.product_variant_pricing where variant_id = (changes->0->>'id')::uuid)
    <> '{"materialCost":"80","shippingCost":"0"}'::jsonb then
    raise exception 'Pricing overrides were not saved.';
  end if;
  changes := jsonb_build_array((changes->0) || jsonb_build_object(
    'expected_name', changes->0->>'name', 'name', 'Pricing conflict'));
  denied := false;
  begin perform public.save_product_variant_edits(f.product_id, changes);
  exception when others then denied := true; end;
  if not denied or exists(select 1 from public.product_variants where product_id=f.product_id and name='Pricing conflict') then
    raise exception 'Stale pricing did not roll back details.';
  end if;
  changes := jsonb_set(changes, '{0,expected_pricing_inputs}', '{"materialCost":"80","shippingCost":"0"}');
  denied := false;
  begin perform public.save_product_variant_edits(f.product_id, jsonb_set(changes, '{0,pricing_inputs}', '{"gstPercent":"101"}'));
  exception when invalid_parameter_value then denied := true; end;
  if not denied or exists(select 1 from public.product_variants where product_id=f.product_id and name='Pricing conflict') then
    raise exception 'Invalid pricing did not roll back details.';
  end if;
  if not public.save_product_variant_edits(f.product_id, jsonb_set(changes, '{0,pricing_inputs}', '{}')) then
    raise exception 'Pricing reset not confirmed.';
  end if;
  if exists(select 1 from public.product_variant_pricing where variant_id=(changes->0->>'id')::uuid) then
    raise exception 'Reset did not remove overrides.';
  end if;
  insert into public.product_variant_pricing(variant_id,inputs) values (f.variant_a,'{"materialCost":"80"}');

  select jsonb_build_array(jsonb_build_object(
    'id', v.id, 'expected_name', v.name, 'expected_color', v.color, 'expected_price', v.price,
    'expected_in_stock', v.in_stock, 'expected_quantity', v.available_quantity, 'expected_image_path', v.image_path,
    'name', v.name, 'color', v.color, 'price', v.price, 'in_stock', v.in_stock,
    'quantity', v.available_quantity, 'image_path', a.image_path, 'image_url', a.image_url,
    'library_image_path', a.image_path))
  into changes from public.product_variants v, public.admin_image_assets a
  where v.id = f.variant_b and a.id = f.image_id;
  if not public.save_product_variant_edits(f.product_id, changes) then
    raise exception 'Library image save not confirmed.';
  end if;
  if (select library_image_path from public.product_variants where id = f.variant_b)
    is distinct from changes->0->>'library_image_path' then
    raise exception 'Selected library image was not retained.';
  end if;
  changes := jsonb_build_array((changes->0) || jsonb_build_object(
    'expected_image_path', changes->0->>'image_path',
    'image_path', 'missing-library-image', 'library_image_path', 'missing-library-image'));
  denied := false;
  begin perform public.save_product_variant_edits(f.product_id, changes);
  exception when raise_exception then
    if sqlerrm <> 'The selected library image is no longer available.' then raise; end if;
    denied := true;
  end;
  if not denied or (select image_path from public.product_variants where id = f.variant_b) = 'missing-library-image' then
    raise exception 'A missing selected library image was accepted.';
  end if;
  if has_function_privilege('authenticated', 'public.save_product_variant_edits_internal(uuid,jsonb)', 'execute') then
    raise exception 'The internal variant edit function can be called directly.';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text,true)
from variant_edit_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  begin perform public.save_product_variant_edits((select product_id from variant_edit_fixture), '[]');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Unverified admin could save.'; end if;
end $$;
reset role;
set local role anon;
do $$
declare denied boolean := false;
begin
  if exists(select 1 from public.product_variant_pricing) then raise exception 'Anonymous pricing read allowed.'; end if;
  begin perform public.save_product_variant_edits(gen_random_uuid(), '[]');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Anonymous save allowed.'; end if;
end $$;
reset role;
rollback;
