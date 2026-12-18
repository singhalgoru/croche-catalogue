import { beforeEach, expect, it, vi } from 'vitest';
import { readWorkProgress, submitWorkProgress } from './artisanWork';
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabaseConfig', () => ({ loadSupabase: async () => ({ rpc }) }));
const assignment = { assignmentId: '00000000-0000-4000-8000-000000000001', recipientName: 'Maker',
  subject: 'Flowers', deliveryDate: '2099-12-01', completedAt: null, items: [{ name: 'Flower', quantity: 2 }], latestUpdate: null };
beforeEach(() => {
  vi.clearAllMocks();
});
it('rejects a saved progress response whose quantities exceed the actual assignment', async () => {
  rpc.mockResolvedValue({ data: { ...assignment, latestUpdate: {
    id: '00000000-0000-4000-8000-000000000002', createdAt: '2026-12-18T00:00:00Z',
    details: { completedQuantities: [3], status: 'on_track', expectedDate: null, comment: '' },
  } } });
  await expect(readWorkProgress('private-token')).rejects.toThrow('Invalid saved work progress');
  rpc.mockResolvedValue({ data: { ...assignment, items: [] } });
  await expect(readWorkProgress('private-token')).rejects.toThrow('Invalid work progress');
});
it('does not confirm an update unless the matching request receipt is returned', async () => {
  const details = { completedQuantities: [1], status: 'on_track' as const, expectedDate: null, comment: '' };
  rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ error: { message: 'Link expired' } });
  await expect(submitWorkProgress('private-token', assignment.assignmentId, details)).rejects.toThrow('Retry this same update');
  await expect(submitWorkProgress('private-token', assignment.assignmentId, details)).rejects.toThrow('Link expired');
});
