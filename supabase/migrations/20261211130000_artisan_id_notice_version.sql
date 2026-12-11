alter function public.submit_artisan_application(uuid,jsonb,text,text,text,jsonb,jsonb,text)
  rename to submit_artisan_application_before_full_alternative_id;
revoke all on function public.submit_artisan_application_before_full_alternative_id(uuid,jsonb,text,text,text,jsonb,jsonb,text)
  from public,anon,authenticated;

create function public.submit_artisan_application(
  request_id uuid, application_details jsonb, privacy_version text, invitation_token text,
  dispatch_terms_version text default null, identity_document jsonb default null,
  profile_photo jsonb default null, applicant_email text default null
)
returns uuid language plpgsql security definer set search_path=''
as $$
declare existing_version text; result uuid;
begin
  if privacy_version is distinct from '2026-12-11.2' then
    return public.submit_artisan_application_before_full_alternative_id(
      request_id,application_details,privacy_version,invitation_token,
      dispatch_terms_version,identity_document,profile_photo,applicant_email);
  end if;
  perform pg_catalog.pg_advisory_xact_lock(817265);
  select a.consent_version into existing_version from public.artisan_applications a
    where a.id=request_id for update;
  if found then
    if existing_version is distinct from privacy_version then
      raise exception 'Application request changed. Contact Luvia for corrections.';
    end if;
    update public.artisan_applications set consent_version='2026-11-01.1' where id=request_id;
  end if;
  result:=public.submit_artisan_application_before_full_alternative_id(
    request_id,application_details,'2026-11-01.1',invitation_token,
    dispatch_terms_version,identity_document,profile_photo,applicant_email);
  update public.artisan_applications set consent_version=privacy_version where id=result;
  update public.artisan_identity_documents set consent_version=privacy_version where application_id=result;
  return result;
end;
$$;

create or replace function public.save_artisan_identity_document(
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
    raise exception 'Provide one prepared ID image with consent.';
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
  values(application_id,identity_document->>'documentType',document_bytes,'image/webp','2026-12-11.2')
  on conflict on constraint artisan_identity_documents_pkey do update set document_type=excluded.document_type,content=excluded.content,
    content_type=excluded.content_type,consent_version=excluded.consent_version,consented_at=now(),expires_at=now()+interval '30 days';
  update public.artisan_applications a
  set identity_type=identity_document->>'documentType',identity_expires_at=now()+interval '30 days',
    version=version+1,updated_at=now()
  where a.id=application_id returning * into saved;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
  values(application_id,auth.uid(),'ID uploaded by admin; artisan consent confirmed (2026-12-11.2)',saved.status,saved.status);
  return to_jsonb(saved)-'user_id';
end;
$$;
revoke all on function public.submit_artisan_application(uuid,jsonb,text,text,text,jsonb,jsonb,text) from public,anon;
grant execute on function public.submit_artisan_application(uuid,jsonb,text,text,text,jsonb,jsonb,text) to authenticated;

create or replace function public.require_new_artisan_identity()
returns trigger language plpgsql set search_path=''
as $$
begin
  if new.identity_type is null then
    raise exception 'Upload one government ID photo to submit your application.';
  end if;
  return new;
end;
$$;
