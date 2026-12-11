create function public.save_artisan_identity_document(
  application_id uuid, expected_version integer, identity_document jsonb, artisan_consent_confirmed boolean
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare saved public.artisan_applications; document_bytes bytea;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if artisan_consent_confirmed is distinct from true then
    raise exception 'Confirm the artisan consented to private ID storage and review.';
  end if;
  if identity_document is null or jsonb_typeof(identity_document) is distinct from 'object'
    or identity_document->>'documentType' is null or identity_document->>'documentType' not in ('masked_aadhaar','alternative_id')
    or identity_document->>'contentType' is distinct from 'image/webp'
    or identity_document->'consent' is distinct from 'true'::jsonb
    or jsonb_typeof(identity_document->'data') is distinct from 'string'
    or length(identity_document->>'data') not between 24 and 1398104
    or identity_document->>'data' !~ '^[A-Za-z0-9+/]+={0,2}$'
    or exists(select 1 from jsonb_object_keys(identity_document) k where k not in ('documentType','contentType','consent','data')) then
    raise exception 'Provide one prepared masked ID image with consent.';
  end if;
  document_bytes := decode(identity_document->>'data','base64');
  if octet_length(document_bytes) not between 16 and 1048576
    or substring(document_bytes from 1 for 4) <> decode('52494646','hex')
    or substring(document_bytes from 9 for 4) <> decode('57454250','hex') then
    raise exception 'Invalid ID image. Use a JPG, PNG or WebP photo prepared by the application form.';
  end if;
  select * into saved from public.artisan_applications a where a.id = application_id for update;
  if not found or saved.version is distinct from expected_version then
    raise exception 'Application changed. Refresh before uploading ID.';
  end if;
  if exists(select 1 from public.artisan_identity_documents d
    where d.application_id = save_artisan_identity_document.application_id and d.expires_at > now()) then
    raise exception 'An unexpired ID is already stored. Review and remove it before uploading another.';
  end if;
  insert into public.artisan_identity_documents(application_id,document_type,content,content_type,consent_version)
  values(application_id,identity_document->>'documentType',document_bytes,'image/webp','2026-12-11.1')
  on conflict on constraint artisan_identity_documents_pkey do update set document_type=excluded.document_type,content=excluded.content,
    content_type=excluded.content_type,consent_version=excluded.consent_version,consented_at=now(),expires_at=now()+interval '30 days';
  update public.artisan_applications a
  set identity_type=identity_document->>'documentType',identity_expires_at=now()+interval '30 days',
    version=version+1,updated_at=now()
  where a.id=application_id returning * into saved;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
  values(application_id,auth.uid(),'ID uploaded by admin; artisan consent confirmed (2026-12-11.1)',saved.status,saved.status);
  return to_jsonb(saved)-'user_id';
end;
$$;
revoke all on function public.save_artisan_identity_document(uuid,integer,jsonb,boolean) from public,anon;
grant execute on function public.save_artisan_identity_document(uuid,integer,jsonb,boolean) to authenticated;

create function public.download_artisan_identity_document(application_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare document jsonb; application_status text;
begin
  document := public.read_artisan_identity_document(application_id);
  select a.status into application_status from public.artisan_applications a where a.id=application_id;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
  values(application_id,auth.uid(),'ID downloaded',application_status,application_status);
  return document;
end;
$$;
revoke all on function public.download_artisan_identity_document(uuid) from public,anon;
grant execute on function public.download_artisan_identity_document(uuid) to authenticated;
