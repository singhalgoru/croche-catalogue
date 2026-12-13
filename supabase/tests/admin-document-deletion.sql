begin;
create or replace function public.is_catalogue_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.jwt()->>'test_admin' = 'true', false) $$;
create temporary table document_deletion_fixture as
select gen_random_uuid() as id, user_id from public.catalogue_admins order by user_id limit 1;
insert into public.admin_document_assets(id, folder, filename, media_type, size_bytes, object_key, uploaded_by)
select id, 'document-test', 'fixture.pdf', 'application/pdf', 100,
  'private-library/documents/document-test/' || user_id || '/' || id || '.pdf', user_id from document_deletion_fixture;
select set_config('request.jwt.claims', '{"test_admin":"true"}', true);
do $$
declare doc_id uuid;
begin
  select id into doc_id from document_deletion_fixture;
  if doc_id is null then raise exception 'An admin fixture is required.'; end if;
  if has_function_privilege('anon','public.begin_admin_document_delete(uuid)','execute')
    or has_function_privilege('authenticated','public.finish_admin_document_delete(uuid)','execute') then
    raise exception 'Document deletion RPC privileges are too broad.';
  end if;
  perform public.begin_admin_document_delete(doc_id);
  if (select status from public.admin_document_assets where id=doc_id) <> 'deleting' then
    raise exception 'Document deletion was not fenced.';
  end if;
  perform public.begin_admin_document_delete(doc_id);
  if not public.finish_admin_document_delete(doc_id) then raise exception 'Document deletion did not finish.'; end if;
  if (select status from public.admin_document_assets where id=doc_id) <> 'deleted' then
    raise exception 'Document deletion was not recorded.';
  end if;
end $$;
rollback;
