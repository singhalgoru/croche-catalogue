// @vitest-environment node
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), status: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock('../_shared/cashfreeLive.ts', () => ({ getCashfreeLiveStatus: mocks.status }));
const id = 'LUVIA_' + 'a'.repeat(32);
const timestamp = '1796198400000';
const payload = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK',
  data: { order: { order_id: id, order_amount: 550.25, order_currency: 'INR' } } });
let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] },
    serve: (handler: typeof handle) => { handle = handler; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'service',
    CASHFREE_LIVE_CLIENT_ID: 'client', CASHFREE_LIVE_CLIENT_SECRET: 'secret', CASHFREE_LIVE_ENABLED: 'false' };
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: { id: 'order', total_paise: 55025, currency: 'INR' }, error: null }) };
    return query;
  });
  mocks.status.mockResolvedValue({ state: 'PAID', paymentId: '12345' });
  mocks.rpc.mockResolvedValue({ data: { status: 'paid' }, error: null });
});
function request(body = payload, signBody = body) {
  const signature = createHmac('sha256', 'secret').update(timestamp + signBody).digest('base64');
  return new Request('https://example.test', { method: 'POST',
    headers: { 'x-webhook-timestamp': timestamp, 'x-webhook-signature': signature }, body });
}

it('verifies a signed event and captured provider payment before settlement', async () => {
  expect((await handle(request())).status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret' }, id, 55025);
  expect(mocks.rpc).toHaveBeenCalledWith('settle_provider_live_checkout', {
    p_order_id: 'order', p_provider: 'cashfree', payment_id: '12345', amount_paise: 55025, payment_currency: 'INR',
  });
});

it('rejects invalid signatures and mismatched amounts without settlement', async () => {
  expect((await handle(request(payload + ' ', payload))).status).toBe(401);
  expect((await handle(request(payload.replace('550.25', '1')))).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('acknowledges signed notifications for other orders without settlement', async () => {
  const otherOrder = payload.replace(id, 'dashboard_test_order');
  const response = await handle(request(otherOrder));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ received: true, ignored: true });
  expect(mocks.status).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('retries when the provider has not independently confirmed success', async () => {
  mocks.status.mockResolvedValueOnce({ state: 'ACTIVE', paymentId: null }).mockRejectedValueOnce(new Error('unavailable'));
  expect((await handle(request())).status).toBe(503);
  expect((await handle(request())).status).toBe(503);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
