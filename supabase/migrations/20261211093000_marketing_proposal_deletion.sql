alter table public.marketing_campaign_drafts
  add column deletion_requested_at timestamptz,
  add column deletion_started_at timestamptz,
  add column meta_deletion_confirmed boolean not null default false;

create policy marketing_drafts_no_inserted_deletion
on public.marketing_campaign_drafts
as restrictive for insert to authenticated
with check (deletion_requested_at is null and deletion_started_at is null and not meta_deletion_confirmed);

create function public.guard_marketing_proposal_deletion()
returns trigger
language plpgsql
set search_path = ''
as $$
declare requested timestamptz;
begin
  if tg_table_name = 'marketing_campaign_drafts' then
    if new.deletion_requested_at is not null and new.status <> old.status then
      raise exception 'Proposal removal has started; review is no longer allowed.';
    end if;
  else
    select deletion_requested_at into requested
    from public.marketing_campaign_drafts where id = new.draft_id for update;
    if requested is not null then
      raise exception 'Proposal removal has started; Meta creation or recovery is no longer allowed.';
    end if;
  end if;
  return new;
end;
$$;

create trigger marketing_draft_deletion_review_guard
before update on public.marketing_campaign_drafts
for each row execute function public.guard_marketing_proposal_deletion();

create trigger marketing_creation_deletion_guard
before insert or update of status on public.marketing_meta_creations
for each row when (new.status = 'creating')
execute function public.guard_marketing_proposal_deletion();

create function public.begin_marketing_proposal_deletion(target_id uuid)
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
  if found and creation.status <> 'created' then
    raise exception 'Meta creation is incomplete or uncertain. Reconcile it in Ads Manager before removal.';
  end if;
  update public.marketing_campaign_drafts
  set deletion_requested_at = coalesce(deletion_requested_at, now()), deletion_started_at = now()
  where id = target_id;
  return jsonb_build_object('draftId', target_id, 'metaDeleted', draft.meta_deletion_confirmed,
    'creation', case when creation.draft_id is null then null else to_jsonb(creation) end);
end;
$$;

create function public.finish_marketing_proposal_deletion(target_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare draft public.marketing_campaign_drafts;
begin
  select * into draft from public.marketing_campaign_drafts where id = target_id for update;
  if not found or draft.deletion_started_at is null then
    raise exception 'No reserved proposal removal was found.';
  end if;
  if not draft.meta_deletion_confirmed and exists (
    select 1 from public.marketing_meta_creations where draft_id = target_id
  ) then
    raise exception 'Meta deletion must be confirmed before removing the proposal.';
  end if;
  delete from public.marketing_meta_creations where draft_id = target_id;
  delete from public.marketing_campaign_drafts where id = target_id;
  return target_id;
end;
$$;

revoke all on function public.begin_marketing_proposal_deletion(uuid) from public, anon, authenticated;
revoke all on function public.finish_marketing_proposal_deletion(uuid) from public, anon, authenticated;
grant execute on function public.begin_marketing_proposal_deletion(uuid) to service_role;
grant execute on function public.finish_marketing_proposal_deletion(uuid) to service_role;
