import { beforeEach, expect, it, vi } from 'vitest';

const { loadClient } = vi.hoisted(() => ({ loadClient: vi.fn() }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: loadClient }));
import { fetchSpotlightSettings, saveSpotlightSettings } from './spotlightSettings';

const query = { select: vi.fn(), eq: vi.fn(), single: vi.fn() };
const client = { from: vi.fn(() => query), rpc: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  loadClient.mockResolvedValue(client);
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.single.mockResolvedValue({ data: {
    product_id: null, eyebrow: null, heading: 'Winter favourite', description: null, link_label: null,
  }, error: null });
  client.rpc.mockResolvedValue({ data: true, error: null });
});

it('loads the public settings and rejects malformed or failed responses', async () => {
  await expect(fetchSpotlightSettings()).resolves.toEqual({
    productId: null, eyebrow: '', heading: 'Winter favourite', description: '', linkLabel: '',
  });
  query.single.mockResolvedValueOnce({ data: { product_id: 3 }, error: null });
  await expect(fetchSpotlightSettings()).rejects.toThrow('Invalid spotlight product');
  query.single.mockResolvedValueOnce({ data: null, error: { message: 'not available' } });
  await expect(fetchSpotlightSettings()).rejects.toThrow('not available');
});

it('saves normalized settings via the guarded RPC and surfaces failures', async () => {
  const input = { productId: 'one', eyebrow: '  Featured  ', heading: ' Winter ', description: '', linkLabel: '' };
  await expect(saveSpotlightSettings(input)).resolves.toMatchObject({ eyebrow: 'Featured', heading: 'Winter' });
  expect(client.rpc).toHaveBeenCalledWith('update_homepage_spotlight', {
    p_product_id: 'one', p_eyebrow: 'Featured', p_heading: 'Winter', p_description: '', p_link_label: '',
  });
  client.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Verified admin required' } });
  await expect(saveSpotlightSettings(input)).rejects.toThrow('Verified admin required');
});
