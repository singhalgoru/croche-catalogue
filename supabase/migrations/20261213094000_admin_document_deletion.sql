alter table public.admin_document_assets add column status text not null default 'available'
  check (status in ('available','deleting','deleted'));

create function public.begin_admin_document_delete(p_id uuid)
returns setof public.admin_document_assets language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  return query update public.admin_document_assets set status='deleting'
    where id=p_id and status in ('available','deleting') returning *;
  if not found then raise exception 'The document is unavailable or already deleted.'; end if;
end $$;
revoke all on function public.begin_admin_document_delete(uuid) from public,anon;
grant execute on function public.begin_admin_document_delete(uuid) to authenticated;

create function public.finish_admin_document_delete(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_document_assets set status='deleted' where id=p_id and status='deleting';
  return found;
end $$;
revoke all on function public.finish_admin_document_delete(uuid) from public,anon,authenticated;
grant execute on function public.finish_admin_document_delete(uuid) to service_role;
