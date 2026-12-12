// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { deleteProposal, parseDeletionInput } from './deletion';

const { loadMetaAccess } = vi.hoisted(() => ({ loadMetaAccess: vi.fn() }));
vi.mock('../_shared/loadMetaAccess.ts', () => ({ loadMetaAccess }));
const draftId = '00000000-0000-4000-8000-000000000001';
const creation = { status: 'created', account_id: '123', campaign_id: '456' };
const store = { reserve: vi.fn(), confirmMeta: vi.fn(), finish: vi.fn(), release: vi.fn() };
const fetcher = vi.fn<typeof fetch>();
const env = () => undefined;
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
beforeEach(() => {
  vi.resetAllMocks();
  store.reserve.mockResolvedValue({ draftId, metaDeleted: false, creation });
  store.confirmMeta.mockResolvedValue(undefined);
  store.finish.mockResolvedValue(draftId);
  store.release.mockResolvedValue(undefined);
  loadMetaAccess.mockResolvedValue({ config: { accountId: '123', accessToken: 'fixture', graphApiVersion: 'v27.0' } });
});

it('requires explicit confirmation, a valid proposal ID, and no caller-supplied Meta IDs', () => {
  expect(parseDeletionInput({ action: 'delete', draftId, confirmDelete: true })).toBe(draftId);
  for (const input of [{ action: 'delete', draftId }, { action: 'delete', draftId: 'bad', confirmDelete: true },
    { action: 'delete', draftId, confirmDelete: true, campaignId: '789' }]) {
    expect(() => parseDeletionInput(input)).toThrow('Confirm removal');
  }
});

it('removes an unsent proposal without Meta credentials or requests', async () => {
  store.reserve.mockResolvedValue({ draftId, metaDeleted: false, creation: null });
  await expect(deleteProposal(draftId, store, env, fetcher)).resolves.toEqual({ deletedDraftId: draftId });
  expect(loadMetaAccess).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  expect(store.confirmMeta).not.toHaveBeenCalled();
  expect(store.finish).toHaveBeenCalledOnce();
});

it('verifies account ownership and Meta deletion before removing the local proposal', async () => {
  fetcher.mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'ACTIVE' }))
    .mockResolvedValueOnce(response({ success: true }))
    .mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'DELETED' }));
  await deleteProposal(draftId, store, env, fetcher);
  expect(fetcher.mock.calls.map(([url, options]) => [String(url), options?.method])).toEqual([
    ['https://graph.facebook.com/v27.0/456?fields=id%2Caccount_id%2Cstatus', 'GET'],
    ['https://graph.facebook.com/v27.0/456', 'POST'],
    ['https://graph.facebook.com/v27.0/456?fields=id%2Caccount_id%2Cstatus', 'GET'],
  ]);
  expect(String(fetcher.mock.calls[1][1]?.body)).toBe('status=DELETED');
  expect(store.confirmMeta.mock.invocationCallOrder[0]).toBeLessThan(store.finish.mock.invocationCallOrder[0]);
});

it('deletes the recorded campaign for an incomplete creation before local cleanup', async () => {
  store.reserve.mockResolvedValue({ draftId, metaDeleted: false, creation: { ...creation, status: 'needs_attention' } });
  fetcher.mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'PAUSED' }))
    .mockResolvedValueOnce(response({ success: true }))
    .mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'DELETED' }));
  await deleteProposal(draftId, store, env, fetcher);
  expect(store.confirmMeta).toHaveBeenCalledOnce();
  expect(store.finish).toHaveBeenCalledOnce();
  expect(store.confirmMeta.mock.invocationCallOrder[0]).toBeLessThan(store.finish.mock.invocationCallOrder[0]);
});

it.each([
  { ...creation, status: 'creating' },
  { ...creation, status: 'needs_attention', campaign_id: null },
])('rejects ongoing or unidentifiable creation attempts', async incomplete => {
  store.reserve.mockResolvedValue({ draftId, metaDeleted: false, creation: incomplete });
  await expect(deleteProposal(draftId, store, env, fetcher)).rejects.toThrow('ledger is incomplete');
  expect(fetcher).not.toHaveBeenCalled();
  expect(store.confirmMeta).not.toHaveBeenCalled();
  expect(store.finish).not.toHaveBeenCalled();
  expect(store.release).toHaveBeenCalledOnce();
});

it('recognizes an already deleted campaign on retry without another write', async () => {
  fetcher.mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'DELETED' }));
  await deleteProposal(draftId, store, env, fetcher);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(store.confirmMeta).toHaveBeenCalledOnce();
  expect(store.finish).toHaveBeenCalledOnce();
});

it('retries only local cleanup after durable Meta confirmation', async () => {
  store.reserve.mockResolvedValue({ draftId, metaDeleted: true, creation });
  await deleteProposal(draftId, store, env, fetcher);
  expect(loadMetaAccess).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  expect(store.finish).toHaveBeenCalledOnce();
});

it.each(['different-account', 'wrong-owner', 'permission', 'timeout', 'unconfirmed', 'not-deleted'])(
  'retains the proposal and releases the attempt on %s failure', async failure => {
    if (failure === 'different-account') loadMetaAccess.mockResolvedValue({ config: { accountId: '789' } });
    else if (failure === 'wrong-owner') fetcher.mockResolvedValueOnce(response({ id: '456', account_id: '789', status: 'PAUSED' }));
    else if (failure === 'permission') fetcher.mockResolvedValueOnce(response({ error: { code: 200 } }, 403));
    else {
      fetcher.mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'PAUSED' }));
      if (failure === 'timeout') fetcher.mockRejectedValueOnce(new Error('timeout'));
      else fetcher.mockResolvedValueOnce(response({ success: failure !== 'unconfirmed' }))
        .mockResolvedValueOnce(response({ id: '456', account_id: '123', status: 'PAUSED' }));
    }
    await expect(deleteProposal(draftId, store, env, fetcher)).rejects.toThrow();
    expect(store.confirmMeta).not.toHaveBeenCalled();
    expect(store.finish).not.toHaveBeenCalled();
    expect(store.release).toHaveBeenCalledOnce();
  },
);

it('does not release someone else’s reservation when the atomic claim fails', async () => {
  store.reserve.mockRejectedValue(new Error('Removal is already in progress.'));
  await expect(deleteProposal(draftId, store, env, fetcher)).rejects.toThrow('already in progress');
  expect(store.release).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('preserves confirmed remote progress when local cleanup fails', async () => {
  store.reserve.mockResolvedValue({ draftId, metaDeleted: true, creation });
  store.finish.mockRejectedValue(new Error('Database unavailable.'));
  await expect(deleteProposal(draftId, store, env, fetcher)).rejects.toThrow('Database unavailable');
  expect(store.release).toHaveBeenCalledOnce();
  expect(fetcher).not.toHaveBeenCalled();
});
