begin;
create temporary table identity_fixture as select gen_random_uuid() admin_id,gen_random_uuid() applicant_id,
  gen_random_uuid() session_id,gen_random_uuid() factor_id,gen_random_uuid() invite_id,gen_random_uuid() application_id,
  repeat('e',64) token,
  '{"fullName":"Synthetic Identity Fixture","address":"Synthetic delivery address","mobile":"9876543210","city":"Gurugram","state":"Haryana","pin":"122001",
    "language":"Hindi","skills":"Crochet flowers","availability":"5 hours/week","experience":"","tools":"",
    "portfolioUrl":"","notes":"","adult":true,"consent":true,"paidTrial":true}'::jsonb details,
  jsonb_build_object('documentType','alternative_id','contentType','image/webp','consent',true,
    'data',encode(decode('52494646080000005745425056503820','hex'),'base64')) document;
grant select on identity_fixture to authenticated,anon;
insert into auth.users(id) select admin_id from identity_fixture;
insert into auth.users(id,is_anonymous) select applicant_id,true from identity_fixture;
insert into public.catalogue_admins(user_id) select admin_id from identity_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,admin_id,'totp','verified',now(),now(),'fixture' from identity_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,admin_id,factor_id,'aal2',now(),now() from identity_fixture;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2','session_id',session_id,
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text,true)
from identity_fixture;
set local role authenticated;
select public.create_artisan_invitation(invite_id,token,'Synthetic Fixture','whatsapp','9876543210') from identity_fixture;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',applicant_id,'role','authenticated')::text,true) from identity_fixture;
set local role authenticated;
do $$ declare f record; bad_document jsonb; begin
  select * into f from identity_fixture;
  begin
    perform public.submit_artisan_application(f.application_id,f.details,'2026-12-11.2',f.token,'2026-10-29.1',null,null,'maker@example.test');
    raise exception 'FAIL: new application accepted without ID.';
  exception when raise_exception then
    if sqlerrm <> 'Upload one government ID photo to submit your application.' then raise; end if;
  end;
  begin
    perform public.submit_artisan_application(f.application_id,f.details,'2026-12-11.2',f.token,'2026-10-29.1','null'::jsonb,null,'maker@example.test');
    raise exception 'FAIL: new application accepted with JSON null ID.';
  exception when raise_exception then
    if sqlerrm <> 'Provide one prepared ID image and explicit ID verification consent.' then raise; end if;
  end;
  foreach bad_document in array array[
    f.document||'{"consent":false}'::jsonb,
    f.document||'{"documentType":"full_aadhaar"}'::jsonb,
    f.document||'{"contentType":"text/html"}'::jsonb,
    f.document||jsonb_build_object('data',encode(convert_to('<html>not an image</html>','UTF8'),'base64')),
    f.document||jsonb_build_object('data',repeat('a',1398108))
  ] loop
    begin
      perform public.submit_artisan_application(f.application_id,f.details,'2026-12-11.2',f.token,'2026-10-29.1',bad_document,null,'maker@example.test');
      raise exception 'FAIL: invalid ID accepted.';
    exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  end loop;
  perform public.submit_artisan_application(f.application_id,f.details,'2026-12-11.2',f.token,'2026-10-29.1',f.document,null,'maker@example.test');
  perform public.submit_artisan_application(f.application_id,f.details,'2026-12-11.2',f.token,'2026-10-29.1',f.document,null,'maker@example.test');
  begin
    perform public.submit_artisan_application(f.application_id,f.details,'2026-11-01.1',f.token,'2026-10-29.1',f.document,null,'maker@example.test');
    raise exception 'FAIL: older notice silently replaced current consent.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.submit_artisan_application(f.application_id,f.details,'2026-12-11.2',f.token,'2026-10-29.1',null,null,'maker@example.test');
    raise exception 'FAIL: replay silently changed ID.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform 1 from public.artisan_identity_documents;
    raise exception 'FAIL: applicant can read ID bytes.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.read_artisan_identity_document(f.application_id);
    raise exception 'FAIL: applicant can use ID read RPC.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.remove_artisan_identity_document(f.application_id,1);
    raise exception 'FAIL: applicant can remove ID.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.save_artisan_identity_document(f.application_id,1,f.document,true);
    raise exception 'FAIL: applicant can upload ID as admin.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
  begin
    perform public.download_artisan_identity_document(f.application_id);
    raise exception 'FAIL: applicant can download private ID.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
  begin
    perform public.confirm_artisan_live_identity_review(f.application_id,1,true);
    raise exception 'FAIL: applicant can record live review.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
end $$;
reset role;
do $$ begin
  if exists(select 1 from public.artisan_applications where id=(select application_id from identity_fixture))
    and not exists(select 1 from public.artisan_identity_documents where application_id=(select application_id from identity_fixture)) then
    raise exception 'FAIL: application created without its required ID bytes.';
  end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform 1 from public.artisan_identity_documents;
    raise exception 'FAIL: anonymous users can read ID bytes.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.expire_artisan_identity_documents();
    raise exception 'FAIL: anonymous users can run ID cleanup.';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare f record; begin
  select * into f from identity_fixture;
  if (select count(*) from public.artisan_identity_documents where application_id=f.application_id)<>1 then raise exception 'FAIL: ID not stored exactly once.'; end if;
  if not exists(select 1 from public.artisan_applications where id=f.application_id
    and dispatch_terms_version='2026-10-29.1' and dispatch_terms_accepted_at is not null
    and consent_version='2026-12-11.2' and identity_type='alternative_id') then raise exception 'FAIL: acknowledgement metadata missing.'; end if;
  if not exists(select 1 from public.artisan_identity_documents where application_id=f.application_id and expires_at-consented_at=interval '30 days') then raise exception 'FAIL: ID retention interval.'; end if;
  if not exists(select 1 from public.artisan_identity_documents where application_id=f.application_id and consent_version='2026-12-11.2') then
    raise exception 'FAIL: updated identity notice version not retained on retry.';
  end if;
end $$;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal1','session_id',session_id)::text,true) from identity_fixture;
set local role authenticated;
do $$ begin
  begin
    perform public.read_artisan_identity_document((select application_id from identity_fixture));
    raise exception 'FAIL: admin without MFA can read ID.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.save_artisan_identity_document((select application_id from identity_fixture),1,
      (select document from identity_fixture),true);
    raise exception 'FAIL: password-only admin can upload ID.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
  begin
    perform public.download_artisan_identity_document((select application_id from identity_fixture));
    raise exception 'FAIL: password-only admin can download ID.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
  begin
    perform public.confirm_artisan_live_identity_review((select application_id from identity_fixture),1,true);
    raise exception 'FAIL: password-only admin can record live review.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
end $$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated','aal','aal2','session_id',session_id,
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now())))))::text,true)
from identity_fixture;
set local role authenticated;
do $$ declare f record; result jsonb; begin
  select * into f from identity_fixture;
  result:=public.read_artisan_identity_document(f.application_id);
  if result->>'data'<>f.document->>'data' then raise exception 'FAIL: returned wrong ID bytes.'; end if;
  result:=public.list_artisan_applications('Synthetic Identity Fixture','',0);
  if result::text like '%"content"%' or result::text like '%"data"%' then raise exception 'FAIL: directory contains document bytes.'; end if;
  if not exists(select 1 from public.artisan_application_history where application_id=f.application_id and action='ID viewed') then raise exception 'FAIL: ID view not audited.'; end if;
  begin
    perform 1 from public.artisan_identity_documents;
    raise exception 'FAIL: admin can directly select ID bytes.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.remove_artisan_identity_document(f.application_id,999);
    raise exception 'FAIL: stale ID deletion accepted.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.remove_artisan_identity_document(f.application_id,1);
end $$;
reset role;
do $$ begin
  if exists(select 1 from public.artisan_identity_documents where application_id=(select application_id from identity_fixture)) then raise exception 'FAIL: manual ID removal left bytes.'; end if;
  if not exists(select 1 from public.artisan_applications where id=(select application_id from identity_fixture) and identity_type is null and version=2) then raise exception 'FAIL: removal changed application incorrectly.'; end if;
end $$;
set local role authenticated;
do $$ declare f record; saved jsonb; downloaded jsonb; begin
  select * into f from identity_fixture;
  begin
    perform public.save_artisan_identity_document(f.application_id,2,f.document,false);
    raise exception 'FAIL: admin upload without artisan consent accepted.';
  exception when raise_exception then
    if sqlerrm <> 'Confirm the artisan consented to private ID storage and review.' then raise; end if;
  end;
  begin
    perform public.save_artisan_identity_document(f.application_id,2,f.document||'{"consent":false}'::jsonb,true);
    raise exception 'FAIL: invalid admin ID upload accepted.';
  exception when raise_exception then
    if sqlerrm <> 'Provide one prepared ID image with consent.' then raise; end if;
  end;
  begin
    perform public.save_artisan_identity_document(f.application_id,999,f.document,true);
    raise exception 'FAIL: stale admin ID upload accepted.';
  exception when raise_exception then
    if sqlerrm <> 'Application changed. Refresh before uploading ID.' then raise; end if;
  end;
  saved:=public.save_artisan_identity_document(f.application_id,2,f.document||'{"documentType":"alternative_id"}'::jsonb,true);
  if saved->>'identity_type'<>'alternative_id' or (saved->>'version')::integer<>3 then
    raise exception 'FAIL: manual ID upload did not update metadata/version.';
  end if;
  downloaded:=public.download_artisan_identity_document(f.application_id);
  if downloaded->>'data'<>f.document->>'data' then raise exception 'FAIL: wrong downloaded ID bytes.'; end if;
  if not exists(select 1 from public.artisan_application_history where application_id=f.application_id and action='ID downloaded')
    or not exists(select 1 from public.artisan_application_history where application_id=f.application_id and action='ID uploaded by admin; artisan consent confirmed (2026-12-11.2)') then
    raise exception 'FAIL: manual ID access not audited.';
  end if;
  begin
    perform public.save_artisan_identity_document(f.application_id,3,f.document,true);
    raise exception 'FAIL: live ID silently overwritten.';
  exception when raise_exception then
    if sqlerrm <> 'An ID is already stored. Review and remove it before uploading another.' then raise; end if;
  end;
  perform public.remove_artisan_identity_document(f.application_id,3);
end $$;
reset role;
insert into public.artisan_identity_documents(application_id,document_type,content,content_type,consent_version,expires_at)
select application_id,'alternative_id',decode(document->>'data','base64'),'image/webp','2026-10-29.2',now()-interval '1 minute' from identity_fixture;
update public.artisan_applications set identity_type='alternative_id',identity_expires_at=now()-interval '1 minute'
where id=(select application_id from identity_fixture);
set local role authenticated;
do $$ begin
  begin
    perform public.read_artisan_identity_document((select application_id from identity_fixture));
    raise exception 'FAIL: expired ID readable before cleanup.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.download_artisan_identity_document((select application_id from identity_fixture));
    raise exception 'FAIL: expired ID downloadable.';
  exception when raise_exception then
    if sqlerrm <> 'ID document not available or already expired.' then raise; end if;
  end;
end $$;
reset role;
select public.expire_artisan_identity_documents();
do $$ begin
  if exists(select 1 from public.artisan_identity_documents where application_id=(select application_id from identity_fixture))
    or exists(select 1 from public.artisan_applications where id=(select application_id from identity_fixture) and identity_type is not null) then
    raise exception 'FAIL: ID retention cleanup incomplete.';
  end if;
end $$;
do $$ declare f record; target text; begin
  select * into f from identity_fixture;
  foreach target in array array['Trial','Approved'] loop
    begin
      update public.artisan_applications set status=target where id=f.application_id;
      raise exception 'FAIL: unverified artisan can start work.';
    exception when raise_exception then
      if sqlerrm <> 'Complete the consented live video ID review before starting Trial or approving this artisan.' then raise; end if;
    end;
  end loop;
  update public.artisan_applications set identity_verification_required=false where id=f.application_id;
  update public.artisan_applications set status='Approved' where id=f.application_id;
  update public.artisan_applications set status='New',identity_verification_required=true where id=f.application_id;
end $$;
set local role authenticated;
do $$ declare f record; begin
  select * into f from identity_fixture;
  begin
    update public.artisan_applications set identity_verified_at=now() where id=f.application_id;
    raise exception 'FAIL: admin can forge provider verification.';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.confirm_artisan_live_identity_review(f.application_id,5,true);
    raise exception 'FAIL: live review recorded without a current ID.';
  exception when raise_exception then
    if sqlerrm <> 'A current uploaded ID is required before recording the live video review.' then raise; end if;
  end;
end $$;
reset role;
update public.artisan_applications set identity_provider='synthetic-provider',identity_provider_reference='synthetic-reference',
  identity_verified_at=now() where id=(select application_id from identity_fixture);
do $$ begin
  begin
    update public.artisan_applications set status='Approved' where id=(select application_id from identity_fixture);
    raise exception 'FAIL: provider result alone bypasses live review.';
  exception when raise_exception then
    if sqlerrm <> 'Complete the consented live video ID review before starting Trial or approving this artisan.' then raise; end if;
  end;
end $$;
set local role authenticated;
do $$ declare f record; saved jsonb; begin
  select * into f from identity_fixture;
  begin
    perform public.confirm_artisan_live_identity_review(f.application_id,999,true);
    raise exception 'FAIL: stale live review accepted.';
  exception when raise_exception then
    if sqlerrm <> 'Application changed. Refresh before recording the live review.' then raise; end if;
  end;
  begin
    perform public.confirm_artisan_live_identity_review(f.application_id,5,false);
    raise exception 'FAIL: live review recorded without consent confirmation.';
  exception when raise_exception then
    if sqlerrm <> 'Confirm the consented live video ID review.' then raise; end if;
  end;
  saved:=public.save_artisan_identity_document(f.application_id,5,f.document,true);
  if saved->>'identity_verified_at' is not null then
    raise exception 'FAIL: replacing ID did not invalidate provider metadata.';
  end if;
  saved:=public.confirm_artisan_live_identity_review(f.application_id,6,true);
  if saved->>'identity_live_reviewed_at' is null or saved->>'identity_verified_at' is not null
    or (saved->>'version')::integer<>7 then
    raise exception 'FAIL: live review not persisted.';
  end if;
  if not exists(select 1 from public.artisan_application_history where application_id=f.application_id
    and action='Live video ID review completed with artisan consent') then
    raise exception 'FAIL: live video review not audited.';
  end if;
  begin
    perform public.confirm_artisan_live_identity_review(f.application_id,7,true);
    raise exception 'FAIL: duplicate live review accepted.';
  exception when raise_exception then
    if sqlerrm <> 'A live identity review is already recorded.' then raise; end if;
  end;
end $$;
reset role;
update public.artisan_applications set status='Approved' where id=(select application_id from identity_fixture);
update public.artisan_applications set status='New' where id=(select application_id from identity_fixture);
set local role authenticated;
do $$ declare f record; begin
  select * into f from identity_fixture;
  perform public.remove_artisan_identity_document(f.application_id,7);
end $$;
reset role;
do $$ declare f record; begin
  select * into f from identity_fixture;
  if not exists(select 1 from public.artisan_applications where id=f.application_id and identity_live_reviewed_at is not null) then
    raise exception 'FAIL: ID removal erased completed review.';
  end if;
end $$;
set local role authenticated;
do $$ declare f record; saved jsonb; begin
  select * into f from identity_fixture;
  saved:=public.save_artisan_identity_document(f.application_id,8,f.document,true);
  if saved->>'identity_verified_at' is not null or saved->>'identity_provider' is not null
    or saved->>'identity_provider_reference' is not null or saved->>'identity_live_reviewed_at' is not null
    or saved->>'identity_live_reviewed_by' is not null then
    raise exception 'FAIL: replacement ID inherits verification of a different document.';
  end if;
end $$;
do $$ declare f record; saved jsonb; begin
  select * into f from identity_fixture;
  begin
    perform public.renew_artisan_identity_consent(f.application_id,9,false,'2026-12-23.1');
    raise exception 'FAIL: retained ID without renewed consent.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.renew_artisan_identity_consent(f.application_id,9,true,'2026-12-11.2');
    raise exception 'FAIL: older notice allowed non-expiring retention.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.renew_artisan_identity_consent(f.application_id,999,true,'2026-12-23.1');
    raise exception 'FAIL: stale consent renewal accepted.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  perform public.confirm_artisan_live_identity_review(f.application_id,9,true);
  saved:=public.renew_artisan_identity_consent(f.application_id,10,true,'2026-12-23.1');
  if saved->>'identity_expires_at' is not null or saved->>'identity_live_reviewed_at' is null
    or (saved->>'version')::integer<>11 then
    raise exception 'FAIL: renewal did not remove expiry or erased live review.';
  end if;
  if public.download_artisan_identity_document(f.application_id)->>'expiresAt' is not null then
    raise exception 'FAIL: renewed ID download still expires.';
  end if;
  begin
    perform public.save_artisan_identity_document(f.application_id,11,f.document,true,'2026-12-23.1');
    raise exception 'FAIL: non-expiring ID was silently overwritten.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
end $$;
reset role;
select public.expire_artisan_identity_documents();
do $$ begin
  if not exists(select 1 from public.artisan_identity_documents
    where application_id=(select application_id from identity_fixture) and expires_at is null
      and retention_consent_version='2026-12-23.1' and retention_consented_at is not null
      and retention_recorded_by=(select admin_id from identity_fixture)) then
    raise exception 'FAIL: renewal not audited or retained ID deleted by cleanup.';
  end if;
end $$;
set local role authenticated;
do $$ declare f record; saved jsonb; begin
  select * into f from identity_fixture;
  perform public.remove_artisan_identity_document(f.application_id,11);
  saved:=public.save_artisan_identity_document(f.application_id,12,f.document,true,'2026-12-23.1');
  if saved->>'identity_expires_at' is not null or saved->>'identity_live_reviewed_at' is not null then
    raise exception 'FAIL: new admin consent did not retain ID or reset replaced review.';
  end if;
  perform public.confirm_artisan_live_identity_review(f.application_id,13,true);
  perform public.remove_artisan_identity_document(f.application_id,14);
  perform public.save_artisan_identity_document(f.application_id,15,f.document,true);
end $$;
reset role;
update public.artisan_identity_documents set expires_at=now()-interval '1 minute'
  where application_id=(select application_id from identity_fixture);
update public.artisan_applications set identity_expires_at=now()-interval '1 minute'
  where id=(select application_id from identity_fixture);
set local role authenticated;
do $$ begin
  begin
    perform public.renew_artisan_identity_consent((select application_id from identity_fixture),16,true,'2026-12-23.1');
    raise exception 'FAIL: expired ID resurrected without a new upload.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
end $$;
select public.delete_artisan_application(application_id,16) from identity_fixture;
reset role;
do $$ begin
  if exists(select 1 from public.artisan_identity_documents where application_id=(select application_id from identity_fixture)) then
    raise exception 'FAIL: application deletion did not cascade ID bytes.';
  end if;
end $$;

create temporary table retained_application_fixture as select gen_random_uuid() application_id,gen_random_uuid() invite_id,repeat('f',64) token;
grant select on retained_application_fixture to authenticated;
set local role authenticated;
select public.create_artisan_invitation(invite_id,token,'Synthetic Retention Fixture','whatsapp','9876543210')
  from retained_application_fixture;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',applicant_id,'role','authenticated')::text,true) from identity_fixture;
set local role authenticated;
do $$ declare f record; n record; begin
  select * into f from identity_fixture;
  select * into n from retained_application_fixture;
  perform public.submit_artisan_application(n.application_id,f.details,'2026-12-23.1',n.token,'2026-10-29.1',f.document,null,'maker@example.test');
  perform public.submit_artisan_application(n.application_id,f.details,'2026-12-23.1',n.token,'2026-10-29.1',f.document,null,'maker@example.test');
  begin
    perform public.submit_artisan_application(n.application_id,f.details,'2026-12-11.2',n.token,'2026-10-29.1',f.document,null,'maker@example.test');
    raise exception 'FAIL: legacy client changed non-expiring consent on replay.';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin
    perform public.renew_artisan_identity_consent(n.application_id,1,true,'2026-12-23.1');
    raise exception 'FAIL: applicant invoked admin consent renewal.';
  exception when raise_exception then
    if sqlerrm <> 'Verified admin access required.' then raise; end if;
  end;
end $$;
reset role;
select public.expire_artisan_identity_documents();
do $$ begin
  if not exists(select 1 from public.artisan_identity_documents d join public.artisan_applications a on a.id=d.application_id
    where a.id=(select application_id from retained_application_fixture) and d.expires_at is null
      and d.retention_consent_version='2026-12-23.1' and d.retention_consented_at is not null
      and a.identity_expires_at is null and a.consent_version='2026-12-23.1') then
    raise exception 'FAIL: new application consent was not retained across retry and cleanup.';
  end if;
end $$;
rollback;
