import { beforeEach, expect, it, vi } from 'vitest';

const { loadClient } = vi.hoisted(() => ({ loadClient: vi.fn() }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: loadClient }));
import { fetchHamperDrafts, saveHamperDraft } from './hamperDrafts';

const row = {
  id: 'd1', revision: 1, name: 'Gift', description: '', packaging_label: 'Box',
  packaging_price: 40, discount_percent: 5, items: [{ variantId: 'v1', quantity: 2 }],
};
const query = { select: vi.fn(), order: vi.fn() };
const client = { from: vi.fn(() => query), rpc: vi.fn() };
beforeEach(() => {
  vi.resetAllMocks();
  loadClient.mockResolvedValue(client);
  query.select.mockReturnValue(query);
  query.order.mockResolvedValue({ data: [row], error: null });
  client.rpc.mockResolvedValue({ data: row, error: null });
});

it('reads private drafts and rejects malformed responses', async () => {
  await expect(fetchHamperDrafts()).resolves.toEqual([{
    id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: 'Box',
    packagingPrice: 40, discountPercent: 5, items: [{ variantId: 'v1', quantity: 2 }],
  }]);
  query.order.mockResolvedValueOnce({ data: [{ ...row, items: [{ variantId: 'v1', quantity: 0 }] }], error: null });
  await expect(fetchHamperDrafts()).rejects.toThrow('Invalid hamper item');
});

it('sends the revision to the guarded save RPC and surfaces conflicts', async () => {
  const draft = { id: 'd1', revision: 1, name: 'Gift', description: '', packagingLabel: 'Box',
    packagingPrice: 40, discountPercent: 5, items: [{ variantId: 'v1', quantity: 2 }] };
  await saveHamperDraft(draft);
  expect(client.rpc).toHaveBeenCalledWith('save_hamper_draft', {
    p_id: 'd1', p_revision: 1, p_name: 'Gift', p_description: '', p_packaging_label: 'Box',
    p_packaging_price: 40, p_discount_percent: 5, p_items: draft.items,
  });
  client.rpc.mockResolvedValueOnce({ data: null, error: { message: 'This draft changed.' } });
  await expect(saveHamperDraft(draft)).rejects.toThrow('This draft changed.');
});
