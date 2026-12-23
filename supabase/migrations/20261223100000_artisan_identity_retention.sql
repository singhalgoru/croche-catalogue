alter table public.artisan_identity_documents
  alter column expires_at drop not null,
  add column retention_consent_version text,
  add column retention_consented_at timestamptz,
  add column retention_recorded_by uuid references auth.users(id) on delete set null,
  add constraint artisan_identity_retention_consent check (
    expires_at is not null or (
      retention_consent_version is not null and retention_consent_version = '2026-12-23.1'
      and retention_consented_at is not null
    )
  );

alter function public.submit_artisan_application(uuid,jsonb,text,text,text,jsonb,jsonb,text)
  rename to submit_artisan_application_before_identity_retention;
revoke all on function public.submit_artisan_application_before_identity_retention(uuid,jsonb,text,text,text,jsonb,jsonb,text)
  from public,anon,authenticated;

create function public.submit_artisan_application(
  request_id uuid, application_details jsonb, privacy_version text, invitation_token text,
  dispatch_terms_version text default null, identity_document jsonb default null,
  profile_photo jsonb default null, applicant_email text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare existing_version text; result uuid;
begin
  if privacy_version is distinct from '2026-12-23.1' then
    return public.submit_artisan_application_before_identity_retention(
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
    update public.artisan_applications set consent_version='2026-12-11.2' where id=request_id;
  end if;
  result := public.submit_artisan_application_before_identity_retention(
    request_id,application_details,'2026-12-11.2',invitation_token,
    dispatch_terms_version,identity_document,profile_photo,applicant_email);
  update public.artisan_applications set consent_version=privacy_version,identity_expires_at=null where id=result;
  update public.artisan_identity_documents set consent_version=privacy_version,
    retention_consent_version=privacy_version,retention_consented_at=coalesce(retention_consented_at,now()),
    retention_recorded_by=coalesce(retention_recorded_by,auth.uid()),expires_at=null
    where application_id=result;
  return result;
end $$;
revoke all on function public.submit_artisan_application(uuid,jsonb,text,text,text,jsonb,jsonb,text) from public,anon;
grant execute on function public.submit_artisan_application(uuid,jsonb,text,text,text,jsonb,jsonb,text) to authenticated;

drop function public.save_artisan_identity_document(uuid,integer,jsonb,boolean);

create function public.save_artisan_identity_document(
  application_id uuid, expected_version integer, identity_document jsonb, artisan_consent_confirmed boolean,
  retention_notice_version text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare saved public.artisan_applications; document_bytes bytea; expiry timestamptz;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if artisan_consent_confirmed is distinct from true then
    raise exception 'Confirm the artisan consented to private ID storage and review.';
  end if;
  if retention_notice_version is not null and retention_notice_version <> '2026-12-23.1' then
    raise exception 'Use the current ID retention consent notice.';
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
  select * into saved from public.artisan_applications a where a.id=application_id for update;
  if not found or saved.version is distinct from expected_version then
    raise exception 'Application changed. Refresh before uploading ID.';
  end if;
  if exists(select 1 from public.artisan_identity_documents d
    where d.application_id=save_artisan_identity_document.application_id and (d.expires_at is null or d.expires_at>now())) then
    raise exception 'An ID is already stored. Review and remove it before uploading another.';
  end if;
  expiry := case when retention_notice_version is null then now()+interval '30 days' end;
  insert into public.artisan_identity_documents(application_id,document_type,content,content_type,consent_version,
    expires_at,retention_consent_version,retention_consented_at,retention_recorded_by)
  values(application_id,identity_document->>'documentType',document_bytes,'image/webp',coalesce(retention_notice_version,'2026-12-11.2'),
    expiry,retention_notice_version,case when retention_notice_version is not null then now() end,
    case when retention_notice_version is not null then auth.uid() end)
  on conflict on constraint artisan_identity_documents_pkey do update set document_type=excluded.document_type,content=excluded.content,
    content_type=excluded.content_type,consent_version=excluded.consent_version,consented_at=now(),expires_at=excluded.expires_at,
    retention_consent_version=excluded.retention_consent_version,retention_consented_at=excluded.retention_consented_at,
    retention_recorded_by=excluded.retention_recorded_by;
  update public.artisan_applications a set identity_type=identity_document->>'documentType',identity_expires_at=expiry,
    identity_provider=null,identity_provider_reference=null,identity_verified_at=null,
    identity_live_reviewed_at=null,identity_live_reviewed_by=null,version=version+1,updated_at=now()
    where a.id=application_id returning * into saved;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
    values(application_id,auth.uid(),case when retention_notice_version is null
      then 'ID uploaded by admin; artisan consent confirmed (2026-12-11.2)'
      else 'ID uploaded without automatic expiry; artisan consent confirmed (2026-12-23.1)' end,saved.status,saved.status);
  return to_jsonb(saved)-'user_id';
end $$;
revoke all on function public.save_artisan_identity_document(uuid,integer,jsonb,boolean,text) from public,anon;
grant execute on function public.save_artisan_identity_document(uuid,integer,jsonb,boolean,text) to authenticated;

create function public.renew_artisan_identity_consent(
  application_id uuid, expected_version integer, confirmed boolean, consent_version text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare saved public.artisan_applications;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if confirmed is distinct from true or consent_version is distinct from '2026-12-23.1' then
    raise exception 'Confirm renewed artisan consent to private ID storage without automatic expiry.';
  end if;
  select * into saved from public.artisan_applications a where a.id=application_id for update;
  if not found or saved.version is distinct from expected_version then
    raise exception 'Application changed. Refresh before renewing ID consent.';
  end if;
  update public.artisan_identity_documents d set retention_consent_version=renew_artisan_identity_consent.consent_version,
    retention_consented_at=now(),retention_recorded_by=auth.uid(),expires_at=null
    where d.application_id=renew_artisan_identity_consent.application_id and d.expires_at>now();
  if not found then raise exception 'A current uploaded ID is required. Expired or removed IDs need a new upload and consent.'; end if;
  update public.artisan_applications a set identity_expires_at=null,version=version+1,updated_at=now()
    where a.id=application_id returning * into saved;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
    values(application_id,auth.uid(),'ID retention consent renewed without automatic expiry (2026-12-23.1)',saved.status,saved.status);
  return to_jsonb(saved)-'user_id';
end $$;
revoke all on function public.renew_artisan_identity_consent(uuid,integer,boolean,text) from public,anon;
grant execute on function public.renew_artisan_identity_consent(uuid,integer,boolean,text) to authenticated;

create or replace function public.read_artisan_identity_document(application_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare document public.artisan_identity_documents; application_status text;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  select * into document from public.artisan_identity_documents d
    where d.application_id=read_artisan_identity_document.application_id and (d.expires_at is null or d.expires_at>now());
  if not found then raise exception 'ID document not available or already expired.'; end if;
  select a.status into application_status from public.artisan_applications a where a.id=application_id;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
    values(application_id,auth.uid(),'ID viewed',application_status,application_status);
  return jsonb_build_object('documentType',document.document_type,'contentType',document.content_type,
    'data',replace(encode(document.content,'base64'),E'\n',''),'expiresAt',document.expires_at);
end $$;

create or replace function public.confirm_artisan_live_identity_review(application_id uuid,expected_version integer,confirmed boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare saved public.artisan_applications;
begin
  if not public.is_catalogue_admin() then raise exception 'Verified admin access required.'; end if;
  if confirmed is distinct from true then raise exception 'Confirm the consented live video ID review.'; end if;
  select * into saved from public.artisan_applications a where a.id=application_id for update;
  if not found or saved.version is distinct from expected_version then
    raise exception 'Application changed. Refresh before recording the live review.';
  end if;
  if saved.identity_live_reviewed_at is not null then raise exception 'A live identity review is already recorded.'; end if;
  if not exists(select 1 from public.artisan_identity_documents d
    where d.application_id=confirm_artisan_live_identity_review.application_id and (d.expires_at is null or d.expires_at>now())) then
    raise exception 'A current uploaded ID is required before recording the live video review.';
  end if;
  update public.artisan_applications a
    set identity_live_reviewed_at=now(),identity_live_reviewed_by=auth.uid(),version=version+1,updated_at=now()
    where a.id=application_id returning * into saved;
  insert into public.artisan_application_history(application_id,actor_id,action,old_status,new_status)
    values(application_id,auth.uid(),'Live video ID review completed with artisan consent',saved.status,saved.status);
  return to_jsonb(saved)-'user_id';
end $$;
notify pgrst, 'reload schema';
