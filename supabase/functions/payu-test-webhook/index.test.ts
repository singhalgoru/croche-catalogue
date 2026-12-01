// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), fetch: vi.fn() }));
vi.mock('npm:razorpay@2.9.8', () => ({ default: class {} }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({ from: () => new Query(), rpc: mocks.rpc }),
}));

const transactionId = 'T123456789';
const orderId = '00000000-0000-4000-8000-000000000004';
const ownerId = '00000000-0000-4000-8000-000000000003';
let environment: Record<string, string>;
let checkout: Record<string, unknown> | null;
class Query {
  select() { return this; }
  eq() { return this; }
  maybeSingle() { return Promise.resolve({ data: checkout, error: null }); }
}
let handle: (request: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] }, serve: (fn: typeof handle) => { handle = fn; } });
  vi.stubGlobal('fetch', mocks.fetch);
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'test',
    SUPABASE_SERVICE_ROLE_KEY: 'test', PAYU_TEST_ENABLED: 'true', PAYU_TEST_KEY: 'test-key', PAYU_TEST_SALT: 'test-salt' };
  checkout = { order_id: orderId, transaction_id: transactionId, email: 'buyer@example.test', payment_id: null,
    payment_orders: { id: orderId, created_by: ownerId, total_paise: 12500, customer_name: 'Test Buyer',
      is_test_checkout: true, status: 'checkout_claimed' } };
  mocks.rpc.mockImplementation(async () => { if (checkout) checkout.payment_id = '123456789'; return { error: null }; });
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ status: 1, transaction_details: {
    [transactionId]: { status: 'success', unmappedstatus: 'captured', txnid: transactionId,
      mihpayid: '123456789', transaction_amount: '125.00' },
  } })));
});
function payload(changes: Record<string, string> = {}) {
  const fields: Record<string, string> = { key: 'test-key', txnid: transactionId, amount: '125.00',
    productinfo: 'Luvia test checkout', firstname: 'Test Buyer', email: 'buyer@example.test',
    status: 'success', mihpayid: '123456789', ...changes };
  const input = `${fields.additionalCharges ? `${fields.additionalCharges}|` : ''}test-salt|${fields.status}|||||||||||${fields.email}|${fields.firstname}|${fields.productinfo}|${fields.amount}|${fields.txnid}|${fields.key}`;
  fields.hash = createHash('sha512').update(input).digest('hex');
  return new URLSearchParams(fields);
}
function request(form: URLSearchParams) {
  return new Request('https://example.test', { method: 'POST', body: form });
}

it('verifies a signed success with PayU and records it only once for duplicate delivery', async () => {
  expect((await handle(request(payload()))).status).toBe(200);
  expect(mocks.fetch).toHaveBeenCalledOnce();
  expect(mocks.rpc).toHaveBeenCalledWith('verify_payu_test_checkout', {
    target_order_id: orderId, owner_id: ownerId, provider_payment_id: '123456789', amount_paise: 12500,
  });
  expect((await handle(request(payload()))).status).toBe(200);
  expect(mocks.rpc).toHaveBeenCalledOnce();
  expect(mocks.fetch).toHaveBeenCalledOnce();
});

it('rejects a tampered hash and duplicate fields before contacting PayU', async () => {
  const tampered = payload();
  tampered.set('amount', '1.00');
  expect((await handle(request(tampered))).status).toBe(401);
  const duplicate = payload();
  duplicate.append('status', 'failure');
  expect((await handle(request(duplicate))).status).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('does not confirm failures, mismatched orders or provider results', async () => {
  expect(await (await handle(request(payload({ status: 'failure' })))).json()).toEqual({ received: true, ignored: true });
  expect((await handle(request(payload({ amount: '1.00' })))).status).toBe(500);
  mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ status: 1, transaction_details: {
    [transactionId]: { status: 'success', txnid: transactionId, mihpayid: '987654321', transaction_amount: '125.00' },
  } })));
  expect((await handle(request(payload()))).status).toBe(503);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it('supports additional charges and rejects unsupported split responses', async () => {
  expect((await handle(request(payload({ additionalCharges: '5.00' })))).status).toBe(200);
  expect((await handle(request(payload({ splitInfo: '{}' })))).status).toBe(401);
  expect(mocks.rpc).toHaveBeenCalledOnce();
});

it('returns a retryable error when PayU or the database is unavailable', async () => {
  mocks.fetch.mockRejectedValueOnce(new Error('network unavailable'));
  expect((await handle(request(payload()))).status).toBe(503);
  mocks.rpc.mockResolvedValueOnce({ error: { message: 'unavailable' } });
  expect((await handle(request(payload()))).status).toBe(503);
  expect(checkout?.payment_id).toBeNull();
});

it('fails closed for disabled sandbox, unsupported content and oversized requests', async () => {
  environment.PAYU_TEST_ENABLED = 'false';
  expect((await handle(request(payload()))).status).toBe(503);
  environment.PAYU_TEST_ENABLED = 'true';
  expect((await handle(new Request('https://example.test', { method: 'POST', body: '{}' }))).status).toBe(415);
  expect((await handle(request(new URLSearchParams({ data: 'x'.repeat(65537) })))).status).toBe(413);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
