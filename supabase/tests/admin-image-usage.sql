begin;
do $$ begin
  if has_table_privilege('anon', 'public.admin_image_assets', 'select')
    or has_table_privilege('authenticated', 'public.admin_image_assets', 'insert,update,delete') then
    raise exception 'FAIL: image library grants allow unauthorized access.';
  end if;
end $$;
create temporary table image_usage_fixture as
select gen_random_uuid() admin_id, gen_random_uuid() session_id, gen_random_uuid() factor_id,
  gen_random_uuid() image_id, gen_random_uuid() cart_id, gen_random_uuid() order_id,
  'Image usage ' || substr(gen_random_uuid()::text, 1, 8) category_name,
  (select jsonb_build_object('path', p.image_path, 'url', p.image_url)
    from public.products p
    where p.image_url ~ '^https://images[.]luviacreations[.]com/products/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+[.]webp$'
    order by p.id limit 1) legacy_image;
grant select on image_usage_fixture to authenticated;
insert into auth.users(id) select admin_id from image_usage_fixture;
insert into public.catalogue_admins(user_id) select admin_id from image_usage_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from image_usage_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,admin_id,factor_id,'aal2',now(),now() from image_usage_fixture;
insert into public.admin_image_assets(id,folder,filename,image_path,image_url,uploaded_by)
select image_id,'usage-test','fixture.webp','r2:products/usage-test/' || admin_id || '/' || image_id,
  'https://images.luviacreations.com/products/usage-test/' || admin_id || '/' || image_id || '.webp',admin_id
from image_usage_fixture;
do $$ begin
  if (select legacy_image is null from image_usage_fixture) then
    raise exception 'An existing product with a valid legacy cover URL is required.';
  end if;
end $$;
insert into public.categories(name,is_seasonal,cover_image_url)
select category_name,true,legacy_image->>'url'
from image_usage_fixture;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
insert into public.carts(id,user_id) select cart_id,admin_id from image_usage_fixture;
insert into public.cart_items(cart_id,product_id,variant_id,product_name,variant_name,image_url)
select cart_id,'fixture-product','fixture-variant','Fixture','Standard',
  'https://images.luviacreations.com/products/usage-test/' || admin_id || '/' || image_id || '.webp'
from image_usage_fixture;
insert into public.payment_orders(id,reference,request_key,created_by,customer_name,customer_contact,
  subtotal_paise,shipping_paise,total_paise,expires_at)
select order_id,'TEST-' || order_id,gen_random_uuid(),admin_id,'Fixture','+919123456789',
  100,0,100,now() + interval '1 hour' from image_usage_fixture;
insert into public.payment_order_items(order_id,product_id,variant_id,product_name,variant_name,image_url,unit_price_paise,quantity)
select order_id,gen_random_uuid(),gen_random_uuid(),'Fixture','Standard',
  'https://images.luviacreations.com/products/usage-test/' || admin_id || '/' || image_id || '.webp',100,1
from image_usage_fixture;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2',
  'session_id',session_id,'amr',jsonb_build_array(jsonb_build_object('method','totp',
  'timestamp',floor(extract(epoch from now())))))::text,true) from image_usage_fixture;
set local role authenticated;
do $$
declare fixture record; count_found integer;
begin
  select * into fixture from image_usage_fixture;
  if not exists (select 1 from public.admin_image_assets where id = fixture.image_id) then
    raise exception 'FAIL: verified admin cannot inspect the image library.';
  end if;
  select count(*) into count_found from public.admin_image_usage(
    'r2:products/usage-test/' || fixture.admin_id || '/' || fixture.image_id,
    'https://images.luviacreations.com/products/usage-test/' || fixture.admin_id || '/' || fixture.image_id || '.webp'
  ) where kind in ('Cart','Order');
  if count_found <> 2 then raise exception 'FAIL: expected cart and order usage.'; end if;
  if not exists (
    select 1 from public.admin_image_usage(fixture.legacy_image->>'path', fixture.legacy_image->>'url')
    where kind = 'Collection' and location = fixture.category_name
  ) then raise exception 'FAIL: expected legacy collection usage.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1',
  'session_id',session_id)::text,true) from image_usage_fixture;
set local role authenticated;
do $$
begin
  if exists (select 1 from public.admin_image_assets where id = (select image_id from image_usage_fixture)) then
    raise exception 'FAIL: unverified session inspected the image library.';
  end if;
  begin
    perform public.admin_image_usage('r2:products/usage-test/example','https://example.test/example.webp');
    raise exception 'FAIL: unverified session inspected asset usage.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
end $$;
reset role;
rollback;
