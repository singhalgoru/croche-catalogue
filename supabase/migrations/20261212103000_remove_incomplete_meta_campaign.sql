create or replace function public.begin_marketing_proposal_deletion(target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.marketing_campaign_drafts;
  creation public.marketing_meta_creations;
begin
  select * into draft from public.marketing_campaign_drafts where id = target_id for update;
  if not found then raise exception 'Saved proposal was not found. Refresh the list.'; end if;
  if draft.deletion_started_at is not null then
    raise exception 'Removal is already in progress. Contact the operator if it does not finish.';
  end if;
  select * into creation from public.marketing_meta_creations where draft_id = target_id for update;
  if found and (creation.status = 'creating' or creation.campaign_id is null) then
    raise exception 'Meta creation is still in progress or its campaign ID is unknown. Reconcile it in Ads Manager before removal.';
  end if;
  update public.marketing_campaign_drafts
  set deletion_requested_at = coalesce(deletion_requested_at, now()), deletion_started_at = now()
  where id = target_id;
  return jsonb_build_object('draftId', target_id, 'metaDeleted', draft.meta_deletion_confirmed,
    'creation', case when creation.draft_id is null then null else to_jsonb(creation) end);
end;
$$;
