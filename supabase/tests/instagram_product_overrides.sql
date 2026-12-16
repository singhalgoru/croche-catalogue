begin;
create temporary table instagram_override_fixture as
select gen_random_uuid() admin_id, gen_random_uuid() session_id, gen_random_uuid() factor_id,
  gen_random_uuid() product_id, gen_random_uuid() variant_id;
grant select on instagram_override_fixture to authenticated;
insert into auth.users(id) select admin_id from instagram_override_fixture;
insert into public.catalogue_admins(user_id) select admin_id from instagram_override_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from instagram_override_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,admin_id,factor_id,'aal2',now(),now() from instagram_override_fixture;
update public.admin_security_settings set locked = false;
alter table public.instagram_product_overrides disable trigger request_site_rebuild;
insert into public.products(id,name,category,description,color,image_path,image_url,created_by,published,published_at)
select product_id,'Instagram fixture',(select name from public.categories where not is_seasonal limit 1),
  'Instagram test fixture','#ffffff','fixture/'||product_id,'https://example.test/image.png',admin_id,true,now()-interval '1 day'
from instagram_override_fixture;
insert into public.product_variants(id,product_id,name,color,image_path,image_url,in_stock,available_quantity)
select variant_id,product_id,'Default','#ffffff','fixture/'||variant_id,'https://example.test/image.png',true,1
from instagram_override_fixture;
insert into public.instagram_feed_cache(id,username,posts,fetched_at)
values (true,'fixture','[{"id":"123","mediaType":"VIDEO"},{"id":"456","mediaType":"IMAGE"},{"id":"789","mediaType":"CAROUSEL_ALBUM"},{"id":"999","mediaType":"UNKNOWN"}]',now())
on conflict (id) do update set username=excluded.username,posts=excluded.posts,fetched_at=excluded.fetched_at;

select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2',
  'session_id',session_id,'amr',jsonb_build_array(jsonb_build_object('method','totp',
  'timestamp',floor(extract(epoch from now())))))::text,true) from instagram_override_fixture;
set local role authenticated;
do $$
declare product uuid; category text; denied boolean := false;
begin
  select product_id into product from instagram_override_fixture;
  select name into category from public.categories where visible limit 1;
  if category is null then raise exception 'Fixture requires a visible collection.'; end if;
  if not public.set_instagram_product_override('123', product) then raise exception 'Save failed.'; end if;
  if not exists(select 1 from public.instagram_product_overrides where media_id='123' and product_id=product) then
    raise exception 'Override not saved.';
  end if;
  if not public.set_instagram_product_override('456', product) or not public.set_instagram_product_override('789', product) then
    raise exception 'Photo or carousel save failed.';
  end if;
  if (select count(*) from public.instagram_product_overrides where media_id in ('456', '789') and product_id=product) <> 2 then
    raise exception 'Photo or carousel override not saved.';
  end if;
  if not public.set_instagram_destination_override('123', null, category) then raise exception 'Collection save failed.'; end if;
  if not exists(select 1 from public.instagram_product_overrides where media_id='123' and product_id is null and category_name=category) then
    raise exception 'Collection did not replace product.';
  end if;
  if not public.set_instagram_product_override('123', product) then raise exception 'Legacy product save failed.'; end if;
  if not exists(select 1 from public.instagram_product_overrides where media_id='123' and product_id=product and category_name is null) then
    raise exception 'Legacy product did not replace collection.';
  end if;
  begin perform public.set_instagram_destination_override('123', product, category);
  exception when invalid_parameter_value then denied := true; end;
  if not denied then raise exception 'Multiple destinations accepted.'; end if;
  denied := false;
  begin perform public.set_instagram_destination_override('123', null, 'nonexistent fixture collection');
  exception when invalid_parameter_value then denied := true; end;
  if not denied then raise exception 'Unknown collection accepted.'; end if;
  denied := false;
  begin perform public.set_instagram_product_override('999', product);
  exception when invalid_parameter_value then denied := true; end;
  if not denied then raise exception 'Unsupported post accepted.'; end if;
  denied := false;
  begin perform public.set_instagram_product_override('111', product);
  exception when invalid_parameter_value then denied := true; end;
  if not denied then raise exception 'Post outside the feed accepted.'; end if;
  denied := false;
  begin perform public.set_instagram_product_override('123', gen_random_uuid());
  exception when invalid_parameter_value then denied := true; end;
  if not denied then raise exception 'Unavailable product accepted.'; end if;
  denied := false;
  begin delete from public.instagram_product_overrides where media_id='123';
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Direct write allowed.'; end if;
  if not public.set_instagram_product_override('123', null) then raise exception 'Reset failed.'; end if;
  if exists(select 1 from public.instagram_product_overrides where media_id='123') then raise exception 'Reset not saved.'; end if;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1')::text,true)
from instagram_override_fixture;
set local role authenticated;
do $$
declare denied boolean := false;
begin
  begin perform public.set_instagram_product_override('123', null);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Unverified admin could save.'; end if;
  denied := false;
  begin perform public.set_instagram_destination_override('123', null, null);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Unverified admin could save destination.'; end if;
end $$;
reset role;
set local role anon;
do $$
declare denied boolean := false;
begin
  begin perform public.set_instagram_product_override('123', null);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Anonymous save allowed.'; end if;
  denied := false;
  begin perform public.set_instagram_destination_override('123', null, null);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'Anonymous destination save allowed.'; end if;
end $$;
reset role;
rollback;
