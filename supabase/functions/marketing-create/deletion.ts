import { loadMetaAccess } from '../_shared/loadMetaAccess.ts';
import { graph, isRecord } from './meta.ts';

export function parseDeletionInput(value: unknown): string {
  if (!isRecord(value) || value.action !== 'delete' || value.confirmDelete !== true
    || Object.keys(value).some(key => !['action', 'draftId', 'confirmDelete'].includes(key))
    || typeof value.draftId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.draftId)) {
    throw new Error('Confirm removal of a saved proposal and its linked Meta campaign.');
  }
  return value.draftId;
}

export interface DeletionStore {
  reserve: () => Promise<unknown>;
  confirmMeta: () => Promise<void>;
  finish: () => Promise<unknown>;
  release: () => Promise<void>;
}

export async function deleteProposal(
  draftId: string, store: DeletionStore, env: (name: string) => string | undefined, fetcher: typeof fetch = fetch,
) {
  const reserved = await store.reserve();
  try {
    if (!isRecord(reserved) || reserved.draftId !== draftId || typeof reserved.metaDeleted !== 'boolean'
      || (reserved.creation !== null && !isRecord(reserved.creation))) {
      throw new Error('Invalid reserved proposal removal. No Meta deletion was sent.');
    }
    const creation = reserved.creation;
    if (isRecord(creation) && !reserved.metaDeleted) {
      if ((creation.status !== 'created' && creation.status !== 'needs_attention') || typeof creation.account_id !== 'string'
        || typeof creation.campaign_id !== 'string' || !/^\d{1,30}$/.test(creation.campaign_id)) {
        throw new Error('The Meta creation ledger is incomplete. Reconcile it before removal.');
      }
      const { config } = await loadMetaAccess(env);
      if (config.accountId !== creation.account_id) {
        throw new Error('The connected Meta ad account differs from this proposal. Reconnect the original account before removal.');
      }
      const campaign = await graph(config, creation.campaign_id, 'GET',
        { fields: 'id,account_id,status' }, fetcher, 'campaign deletion');
      if (campaign.id !== creation.campaign_id || campaign.account_id !== config.accountId) {
        throw new Error('Unable to verify ownership of the linked Meta campaign. Nothing was deleted.');
      }
      if (campaign.status !== 'DELETED') {
        const result = await graph(config, creation.campaign_id, 'POST',
          { status: 'DELETED' }, fetcher, 'campaign deletion');
        if (result.success !== true) throw new Error('Meta did not confirm campaign deletion. The saved proposal was retained.');
        const deleted = await graph(config, creation.campaign_id, 'GET',
          { fields: 'id,account_id,status' }, fetcher, 'campaign deletion');
        if (deleted.id !== creation.campaign_id || deleted.account_id !== config.accountId || deleted.status !== 'DELETED') {
          throw new Error('Meta campaign deletion could not be verified. The saved proposal was retained; refresh and retry after checking Ads Manager.');
        }
      }
      await store.confirmMeta();
    }
    const removed = await store.finish();
    if (removed !== draftId) throw new Error('Saved proposal removal could not be confirmed. Refresh the list.');
    return { deletedDraftId: draftId };
  } catch (error) {
    try { await store.release(); } catch {
      console.error('Proposal deletion reservation could not be released.');
      throw new Error(`${error instanceof Error ? error.message : 'Proposal removal failed.'} The operator must reconcile the removal reservation before retrying.`);
    }
    throw error;
  }
}
