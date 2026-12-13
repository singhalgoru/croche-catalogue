begin;
create or replace function public.is_catalogue_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.jwt()->>'test_admin' = 'true', false) $$;
create temporary table image_deletion_fixture as
select gen_random_uuid() as image_id, user_id from public.catalogue_admins order by user_id limit 1;
insert into public.admin_image_assets(id, folder, filename, image_path, image_url, uploaded_by)
select image_id, 'image-test', 'fixture.webp', 'r2:products/image-test/' || user_id || '/' || image_id,
  'https://images.luviacreations.com/products/image-test/' || user_id || '/' || image_id || '.webp', user_id
from image_deletion_fixture;
select set_config('request.jwt.claims', '{"test_admin":"true"}', true);
do $$
declare image_id uuid; draft_id uuid;
begin
  select f.image_id into image_id from image_deletion_fixture f;
  if image_id is null then raise exception 'An admin fixture is required.'; end if;
  if has_function_privilege('anon','public.begin_admin_image_delete(uuid)','execute')
    or has_function_privilege('authenticated','public.finish_admin_image_delete(uuid)','execute') then
    raise exception 'Image deletion RPC privileges are too broad.';
  end if;
  insert into public.product_drafts(payload) values (jsonb_build_object('image', upper(image_id::text)))
    returning id into draft_id;
  begin
    perform public.begin_admin_image_delete(image_id);
    raise exception 'A referenced image was deleted.';
  exception when raise_exception then
    if sqlerrm <> 'This image is still in use. Remove its recorded references before deleting it.' then raise; end if;
  end;
  delete from public.product_drafts where id = draft_id;
  perform public.begin_admin_image_delete(image_id);
  perform public.begin_admin_image_delete(image_id);
  begin
    insert into public.product_drafts(payload) values (jsonb_build_object('image', upper(image_id::text)));
    raise exception 'A deleting image was attached to a draft.';
  exception when raise_exception then
    if sqlerrm <> 'A referenced library image is being deleted or is no longer available.' then raise; end if;
  end;
  if not public.finish_admin_image_delete(image_id) then raise exception 'Image deletion did not finish.'; end if;
  begin
    insert into public.product_drafts(payload) values (jsonb_build_object('image', image_id::text));
    raise exception 'A deleted image was attached to a draft.';
  exception when raise_exception then
    if sqlerrm <> 'A referenced library image is being deleted or is no longer available.' then raise; end if;
  end;
end $$;
rollback;
