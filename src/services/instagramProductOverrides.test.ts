import { beforeEach, expect, it, vi } from 'vitest';

const { loadClient } = vi.hoisted(() => ({ loadClient: vi.fn() }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: loadClient }));
import { fetchInstagramProductOverrides, saveInstagramProductOverride } from './instagramProductOverrides';

const query = { select: vi.fn() };
const client = { from: vi.fn(() => query), rpc: vi.fn() };
beforeEach(() => {
  vi.resetAllMocks();
  loadClient.mockResolvedValue(client);
  query.select.mockResolvedValue({ data: [{ media_id: '123', product_id: 'product' }], error: null });
  client.rpc.mockResolvedValue({ data: true, error: null });
});

it('loads validated mappings and rejects errors and malformed responses', async () => {
  await expect(fetchInstagramProductOverrides()).resolves.toEqual({ '123': 'product' });
  query.select.mockResolvedValueOnce({ data: [{ media_id: 'not-an-id', product_id: 'product' }], error: null });
  await expect(fetchInstagramProductOverrides()).rejects.toThrow('Invalid Instagram product settings response');
  query.select.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
  await expect(fetchInstagramProductOverrides()).rejects.toThrow('denied');
});

it('saves and clears through the guarded RPC and surfaces failures', async () => {
  await saveInstagramProductOverride('123', 'product');
  expect(client.rpc).toHaveBeenLastCalledWith('set_instagram_product_override', { p_media_id: '123', p_product_id: 'product' });
  await saveInstagramProductOverride('123', null);
  expect(client.rpc).toHaveBeenLastCalledWith('set_instagram_product_override', { p_media_id: '123', p_product_id: null });
  client.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Verification required' } });
  await expect(saveInstagramProductOverride('123', 'product')).rejects.toThrow('Verification required');
  await expect(saveInstagramProductOverride('bad', 'product')).rejects.toThrow('Invalid Instagram media ID');
});
