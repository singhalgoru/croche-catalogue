begin;

create temporary table marketing_deletion_fixture as
select gen_random_uuid() user_id, gen_random_uuid() session_id, gen_random_uuid() factor_id;
grant select on marketing_deletion_fixture to authenticated;
insert into auth.users(id) select user_id from marketing_deletion_fixture;
insert into public.catalogue_admins(user_id) select user_id from marketing_deletion_fixture;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
select factor_id,user_id,'totp','verified',now(),now(),'fixture' from marketing_deletion_fixture;
insert into auth.sessions(id,user_id,factor_id,aal,created_at,updated_at)
select session_id,user_id,factor_id,'aal2',now(),now() from marketing_deletion_fixture;
select set_config('request.jwt.claims',jsonb_build_object(
  'sub',user_id,'role','authenticated','aal','aal2','session_id',session_id,
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))))
)::text,true) from marketing_deletion_fixture;

set local role authenticated;
do $$
begin
  begin
    perform public.begin_marketing_proposal_deletion(gen_random_uuid());
    raise exception 'FAIL: authenticated user can reserve deletion.' using errcode='23514';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.finish_marketing_proposal_deletion(gen_random_uuid());
    raise exception 'FAIL: authenticated user can finish deletion.' using errcode='23514';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.marketing_campaign_drafts;
    raise exception 'FAIL: direct draft deletion permitted.' using errcode='23514';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.marketing_campaign_drafts(brief,proposal,meta_deletion_confirmed)
    values ('{}','{}',true);
    raise exception 'FAIL: forged Meta deletion confirmation permitted.' using errcode='23514';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role service_role;
do $$
declare
  unsent_id uuid;
  linked_id uuid;
  pending_id uuid;
  reserved jsonb;
begin
  insert into public.marketing_campaign_drafts(brief,proposal) values ('{}','{}') returning id into unsent_id;
  reserved := public.begin_marketing_proposal_deletion(unsent_id);
  if reserved->>'draftId' <> unsent_id::text or reserved->'creation' <> 'null'::jsonb then
    raise exception 'FAIL: unsent proposal reservation invalid.';
  end if;
  begin
    perform public.begin_marketing_proposal_deletion(unsent_id);
    raise exception 'FAIL: concurrent deletion reservation allowed.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Removal is already in progress. Contact the operator if it does not finish.' then raise; end if;
  end;
  begin
    insert into public.marketing_meta_creations(draft_id,account_id,request) values (unsent_id,'123','{}');
    raise exception 'FAIL: creation allowed after removal started.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Proposal removal has started; Meta creation or recovery is no longer allowed.' then raise; end if;
  end;
  begin
    update public.marketing_campaign_drafts set status='approved',reviewed_at=now() where id=unsent_id;
    raise exception 'FAIL: review allowed after removal started.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Proposal removal has started; review is no longer allowed.' then raise; end if;
  end;
  perform public.finish_marketing_proposal_deletion(unsent_id);
  if exists(select 1 from public.marketing_campaign_drafts where id=unsent_id) then
    raise exception 'FAIL: unsent proposal was not removed.';
  end if;

  insert into public.marketing_campaign_drafts(brief,proposal,status,reviewed_at)
  values ('{}','{}','approved',now()) returning id into linked_id;
  insert into public.marketing_meta_creations(draft_id,account_id,status,campaign_id,adset_id,creative_id,ad_id,request)
  values (linked_id,'123','created','456','457','458','459','{}');
  reserved := public.begin_marketing_proposal_deletion(linked_id);
  if reserved->'creation'->>'campaign_id' <> '456' then raise exception 'FAIL: linked campaign missing from reservation.'; end if;
  begin
    perform public.finish_marketing_proposal_deletion(linked_id);
    raise exception 'FAIL: local cleanup allowed before Meta confirmation.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Meta deletion must be confirmed before removing the proposal.' then raise; end if;
  end;
  begin
    update public.marketing_meta_creations set status='creating' where draft_id=linked_id;
    raise exception 'FAIL: recovery allowed after removal started.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Proposal removal has started; Meta creation or recovery is no longer allowed.' then raise; end if;
  end;
  update public.marketing_campaign_drafts set meta_deletion_confirmed=true,deletion_started_at=null where id=linked_id;
  reserved := public.begin_marketing_proposal_deletion(linked_id);
  if reserved->>'metaDeleted' <> 'true' then raise exception 'FAIL: remote confirmation lost on retry.'; end if;
  perform public.finish_marketing_proposal_deletion(linked_id);
  if exists(select 1 from public.marketing_meta_creations where draft_id=linked_id)
    or exists(select 1 from public.marketing_campaign_drafts where id=linked_id) then
    raise exception 'FAIL: linked proposal/ledger cleanup incomplete.';
  end if;

  insert into public.marketing_campaign_drafts(brief,proposal) values ('{}','{}') returning id into pending_id;
  insert into public.marketing_meta_creations(draft_id,account_id,request) values (pending_id,'123','{}');
  begin
    perform public.begin_marketing_proposal_deletion(pending_id);
    raise exception 'FAIL: ongoing creation can be deleted.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Meta creation is still in progress or its campaign ID is unknown. Reconcile it in Ads Manager before removal.' then raise; end if;
  end;
  update public.marketing_meta_creations set status='needs_attention' where draft_id=pending_id;
  begin
    perform public.begin_marketing_proposal_deletion(pending_id);
    raise exception 'FAIL: uncertain creation can be deleted.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Meta creation is still in progress or its campaign ID is unknown. Reconcile it in Ads Manager before removal.' then raise; end if;
  end;
  update public.marketing_meta_creations set campaign_id='456' where draft_id=pending_id;
  reserved := public.begin_marketing_proposal_deletion(pending_id);
  if reserved->'creation'->>'campaign_id' <> '456' then raise exception 'FAIL: incomplete campaign not reserved.'; end if;
  begin
    perform public.finish_marketing_proposal_deletion(pending_id);
    raise exception 'FAIL: incomplete campaign removed without Meta confirmation.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Meta deletion must be confirmed before removing the proposal.' then raise; end if;
  end;
  begin
    update public.marketing_meta_creations set status='creating' where draft_id=pending_id;
    raise exception 'FAIL: recovery allowed after incomplete campaign removal started.' using errcode='23514';
  exception when raise_exception then
    if sqlerrm <> 'Proposal removal has started; Meta creation or recovery is no longer allowed.' then raise; end if;
  end;
  update public.marketing_campaign_drafts set meta_deletion_confirmed=true where id=pending_id;
  perform public.finish_marketing_proposal_deletion(pending_id);
  if exists(select 1 from public.marketing_meta_creations where draft_id=pending_id)
    or exists(select 1 from public.marketing_campaign_drafts where id=pending_id) then
    raise exception 'FAIL: incomplete campaign cleanup failed.';
  end if;
end $$;
reset role;
rollback;
