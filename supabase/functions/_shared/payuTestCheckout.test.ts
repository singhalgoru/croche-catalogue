// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), clientRpc: vi.fn(), adminRpc: vi.fn(), fetch: vi.fn() }));
vi.mock('npm:razorpay@2.9.8', () => ({ default: class {} }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (_url: string, _key: string, options?: { global?: unknown }) => options?.global
    ? { auth: { getUser: mocks.getUser }, rpc: mocks.clientRpc } : { rpc: mocks.adminRpc, from: (table: string) => new Query(table) },
}));

const cartId = '00000000-0000-4000-8000-000000000001';
const requestKey = '00000000-0000-4000-8000-000000000002';
const ownerId = '00000000-0000-4000-8000-000000000003';
const orderId = '00000000-0000-4000-8000-000000000004';
const txnid = 'T123456789';
let environment: Record<string, string>;
let order: Record<string, unknown> | null;
let checkout: Record<string, unknown> | null;
class Query {
  constructor(private table: string) {}
  select() { return this; }
  eq() { return this; }
  gt() { return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { return Promise.resolve({ data: this.table === 'payment_orders' ? order : checkout, error: null }); }
}

let handle: typeof import('./payuTestCheckout').handlePayUTestCheckout;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] } });
  vi.stubGlobal('fetch', mocks.fetch);
  ({ handlePayUTestCheckout: handle } = await import('./payuTestCheckout'));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'test',
    SUPABASE_SERVICE_ROLE_KEY: 'test', PAYU_TEST_ENABLED: 'true', PAYU_TEST_KEY: 'test-key', PAYU_TEST_SALT: 'test-salt' };
  mocks.getUser.mockResolvedValue({ data: { user: { id: ownerId, email_confirmed_at: '2026-01-01', is_anonymous: false } }, error: null });
  mocks.clientRpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'is_catalogue_admin' ? true : null, error: null }));
  mocks.adminRpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'prepare_payu_test_checkout'
    ? { order_id: orderId, transaction_id: txnid, amount_paise: 12500, reference: 'TEST-123',
      customer_name: 'Test Buyer', customer_phone: '+919876543210', email: 'buyer@example.test', verified: false } : null, error: null }));
  order = { id: orderId, total_paise: 12500, reference: 'TEST-123', status: 'checkout_claimed' };
  checkout = { transaction_id: txnid, payment_id: null };
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ status: 1, transaction_details: {
    [txnid]: { status: 'success', unmappedstatus: 'captured', txnid, mihpayid: '123456789', transaction_amount: '125.00' },
  } }), { status: 200 }));
});
function request(body: object) {
  return new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer test' }, body: JSON.stringify(body) });
}

it('allows only a verified admin with the sandbox enabled', async () => {
  mocks.clientRpc.mockResolvedValueOnce({ data: false, error: null });
  expect((await handle(request({ cartId }), 'recover')).status).toBe(403);
  environment.PAYU_TEST_ENABLED = 'false';
  expect((await handle(request({ cartId }), 'recover')).status).toBe(503);
  mocks.getUser.mockResolvedValueOnce({ data: { user: { is_anonymous: true } }, error: null });
  expect((await handle(request({ cartId }), 'recover')).status).toBe(401);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
});

it('signs the authoritative test order and uses the sandbox endpoint', async () => {
  const response = await handle(request({ cartId, requestKey, customerName: 'Test Buyer', customerPhone: '9876543210', customerEmail: 'buyer@example.test' }), 'create');
  const value = await response.json();
  expect(response.status).toBe(200);
  expect(value.url).toBe('https://test.payu.in/_payment');
  expect(value.fields).toMatchObject({ txnid, amount: '125.00', key: 'test-key', phone: '9876543210' });
  expect(value.fields.hash).toMatch(/^[a-f0-9]{128}$/);
  expect(JSON.stringify(value)).not.toContain('test-salt');
});

it('records only a server-confirmed matching payment and supports retry', async () => {
  expect((await handle(request({ cartId, requestKey }), 'verify')).status).toBe(200);
  expect(mocks.fetch).toHaveBeenCalledWith('https://test.payu.in/merchant/postservice.php?form=2', expect.anything());
  expect(mocks.adminRpc).toHaveBeenCalledWith('verify_payu_test_checkout', {
    target_order_id: orderId, owner_id: ownerId, provider_payment_id: '123456789', amount_paise: 12500,
  });
  checkout = { transaction_id: txnid, payment_id: '123456789' };
  expect((await handle(request({ cartId, requestKey }), 'verify')).status).toBe(200);
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it.each([
  { status: 'failure', txnid, mihpayid: '123456789', transaction_amount: '125.00' },
  { status: 'success', txnid: 'different', mihpayid: '123456789', transaction_amount: '125.00' },
  { status: 'success', txnid, mihpayid: '123456789', transaction_amount: '1.00' },
  { status: 'success', txnid, mihpayid: '123456789', unmappedstatus: 'pending', transaction_amount: '125.00' },
])('does not record an unconfirmed or mismatched provider result', async payment => {
  mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ status: 1, transaction_details: { [txnid]: payment } })));
  expect((await handle(request({ cartId, requestKey }), 'verify')).status).toBe(409);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
});
