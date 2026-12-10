// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { easebuzzReverseHash } from '../_shared/easebuzz';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), status: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock('../_shared/easebuzz.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../_shared/easebuzz')>();
  return { ...actual, retrieveEasebuzzTransaction: mocks.status };
});

const txnid = 'EB' + 'a'.repeat(23);
const fields = { key: 'key', txnid, amount: '550.25', productinfo: 'Order',
  firstname: 'Name', email: 'buyer@example.com', status: 'success' };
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
    EASEBUZZ_LIVE_MERCHANT_KEY: 'key', EASEBUZZ_LIVE_SALT: 'salt', EASEBUZZ_LIVE_ENABLED: 'false' };
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: { id: 'order', total_paise: 55025, currency: 'INR' }, error: null }) };
    return query;
  });
  mocks.status.mockResolvedValue({ status: 'success', easebuzzId: 'EASE123', amount: 550.25, success: true });
  mocks.rpc.mockResolvedValue({ data: { status: 'paid' }, error: null });
});
function request(values = fields, alter?: (body: URLSearchParams) => void) {
  const body = new URLSearchParams({ ...values, hash: easebuzzReverseHash(values, 'salt') });
  alter?.(body);
  return new Request('https://example.test', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
}

it('verifies the signed webhook and independently retrieves payment before settling', async () => {
  expect((await handle(request())).status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith({ merchantKey: 'key', salt: 'salt', environment: 'prod' }, txnid);
  expect(mocks.rpc).toHaveBeenCalledWith('settle_provider_live_checkout', {
    p_order_id: 'order', p_provider: 'easebuzz', payment_id: 'EASE123', amount_paise: 55025, payment_currency: 'INR',
  });
});

it('rejects altered, duplicate and mismatched amount fields without settling', async () => {
  expect((await handle(request(fields, body => body.set('status', 'failed')))).status).toBe(401);
  expect((await handle(request(fields, body => body.append('txnid', txnid)))).status).toBe(401);
  expect((await handle(request({ ...fields, amount: '1.00' }))).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('retries an unconfirmed success or provider amount mismatch', async () => {
  mocks.status.mockResolvedValueOnce({ status: 'pending', easebuzzId: null, amount: 550.25, success: false })
    .mockResolvedValueOnce({ status: 'success', easebuzzId: 'EASE123', amount: 1, success: true });
  expect((await handle(request())).status).toBe(503);
  expect((await handle(request())).status).toBe(503);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('acknowledges a signed event belonging to another transaction', async () => {
  expect(await (await handle(request({ ...fields, txnid: 'OTHER' }))).json()).toEqual({ received: true, ignored: true });
  expect(mocks.status).not.toHaveBeenCalled();
});
