begin;

-- This transaction replaces only the authorization predicate so RLS can be
-- exercised without creating a real MFA session in the restored database.
create or replace function public.is_catalogue_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.jwt()->>'test_admin' = 'true', false) $$;

create temporary table document_fixture as
  select gen_random_uuid() as id, user_id from public.catalogue_admins order by user_id limit 1;
do $$
begin
  if not exists(select 1 from document_fixture) then raise exception 'An admin fixture is required.'; end if;
  if has_table_privilege('anon', 'public.admin_document_assets', 'select')
    or has_table_privilege('authenticated', 'public.admin_document_assets', 'insert')
    or has_table_privilege('authenticated', 'public.admin_document_assets', 'update')
    or has_table_privilege('authenticated', 'public.admin_document_assets', 'delete') then
    raise exception 'Document table privileges are too broad.';
  end if;
end $$;

insert into public.admin_document_assets(id, folder, filename, media_type, size_bytes, object_key, uploaded_by)
select id, 'document-test', 'fixture.pdf', 'application/pdf', 100,
  'private-library/documents/document-test/' || user_id || '/' || id || '.pdf', user_id from document_fixture;

do $$
begin
  begin
    insert into public.admin_document_assets(id, folder, filename, media_type, size_bytes, object_key, uploaded_by)
      select gen_random_uuid(), '../unsafe', 'fixture.pdf', 'application/pdf', 100, 'unsafe', user_id from document_fixture;
    raise exception 'Unsafe document key was accepted.';
  exception when check_violation then null; end;
  begin
    insert into public.admin_document_assets(id, folder, filename, media_type, size_bytes, object_key, uploaded_by)
      select new_id, 'document-test', 'fixture.pdf', 'application/pdf', 10485761,
        'private-library/documents/document-test/' || user_id || '/' || new_id || '.pdf', user_id
      from (select gen_random_uuid() as new_id, user_id from document_fixture) f;
    raise exception 'Oversized document was accepted.';
  exception when check_violation then null; end;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"test_admin":"false"}', true);
do $$
begin
  if exists(select 1 from public.admin_document_assets) then raise exception 'Non-admin can inspect documents.'; end if;
end $$;
select set_config('request.jwt.claims', '{"test_admin":"true"}', true);
do $$
begin
  if not exists(select 1 from public.admin_document_assets where filename = 'fixture.pdf') then
    raise exception 'Verified admin cannot inspect documents.';
  end if;
end $$;

rollback;
