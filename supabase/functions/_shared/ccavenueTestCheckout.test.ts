// @vitest-environment node
import { createDecipheriv, createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), clientRpc: vi.fn(), adminRpc: vi.fn(), eq: vi.fn() }));
vi.mock('npm:razorpay@2.9.8', () => ({ default: class {} }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (_url: string, _key: string, options?: { global?: unknown }) => options?.global
    ? { auth: { getUser: mocks.getUser }, rpc: mocks.clientRpc } : { rpc: mocks.adminRpc, from: () => new Query() },
}));

const cartId = '00000000-0000-4000-8000-000000000001';
const requestKey = '00000000-0000-4000-8000-000000000002';
const ownerId = '00000000-0000-4000-8000-000000000003';
const orderId = '00000000-0000-4000-8000-000000000004';
const transactionId = 'T' + 'a'.repeat(32);
class Query {
  select() { return this; }
  eq(key: string, value: unknown) { mocks.eq(key, value); return this; }
  gt() { return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { return Promise.resolve({ data: { request_key: requestKey, reference: 'TEST-123',
    ccavenue_test_checkouts: { transaction_id: transactionId, response_status: null } }, error: null }); }
}
let environment: Record<string, string>;
let handle: typeof import('./ccavenueTestCheckout').handleCCAvenueTestCheckout;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] } });
  ({ handleCCAvenueTestCheckout: handle } = await import('./ccavenueTestCheckout'));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'test',
    SUPABASE_SERVICE_ROLE_KEY: 'test', CCAVENUE_TEST_ENABLED: 'true', CCAVENUE_TEST_MERCHANT_ID: 'merchant',
    CCAVENUE_TEST_ACCESS_CODE: 'access', CCAVENUE_TEST_WORKING_KEY: 'private-test-key' };
  mocks.getUser.mockResolvedValue({ data: { user: { id: ownerId, email_confirmed_at: '2026-01-01', is_anonymous: false } }, error: null });
  mocks.clientRpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'is_catalogue_admin' ? true : null, error: null }));
  mocks.adminRpc.mockResolvedValue({ data: { order_id: orderId, transaction_id: transactionId, amount_paise: 12500,
    reference: 'TEST-123', customer_name: 'Test Buyer', customer_phone: '+919876543210', email: 'buyer@example.test' }, error: null });
});
function request() {
  return new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer test' },
    body: JSON.stringify({ cartId, requestKey, customerName: 'Test Buyer', customerPhone: '9876543210', customerEmail: 'buyer@example.test' }) });
}

it('only permits a verified admin when the sandbox is explicitly enabled', async () => {
  mocks.clientRpc.mockResolvedValueOnce({ data: false, error: null });
  expect((await handle(request(), 'create')).status).toBe(403);
  environment.CCAVENUE_TEST_ENABLED = 'false';
  expect((await handle(request(), 'create')).status).toBe(503);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
});

it('encrypts the authoritative test order and only sends it to the sandbox', async () => {
  const response = await handle(request(), 'create');
  const result = await response.json();
  expect(response.status).toBe(200);
  expect(result.url).toBe('https://test.ccavenue.com/transaction/transaction.do?command=initiateTransaction');
  expect(JSON.stringify(result)).not.toContain('private-test-key');
  const decipher = createDecipheriv('aes-128-cbc', createHash('md5').update('private-test-key').digest(), Uint8Array.from({ length: 16 }, (_, i) => i));
  const value = decipher.update(result.fields.encRequest, 'hex', 'utf8') + decipher.final('utf8');
  const fields = new URLSearchParams(value);
  expect(fields.get('order_id')).toBe(transactionId);
  expect(fields.get('amount')).toBe('125.00');
  expect(fields.get('currency')).toBe('INR');
  expect(fields.get('redirect_url')).toBe('https://example.test/functions/v1/ccavenue-test-return');
});

it('limits recovery to the signed-in admin and never reports a payment as verified', async () => {
  environment.CCAVENUE_TEST_ENABLED = 'false';
  delete environment.CCAVENUE_TEST_WORKING_KEY;
  const result = await (await handle(request(), 'recover')).json();
  expect(mocks.eq).toHaveBeenCalledWith('created_by', ownerId);
  expect(mocks.eq).toHaveBeenCalledWith('is_test_checkout', true);
  expect(result.checkout).toEqual({ requestKey, reference: 'TEST-123', transactionId, responseStatus: null });
});
