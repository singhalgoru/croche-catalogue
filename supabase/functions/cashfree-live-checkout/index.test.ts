// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), clientRpc: vi.fn(), adminRpc: vi.fn(), from: vi.fn(),
  create: vi.fn(), status: vi.fn(), releasable: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (_url: string, key: string) => key === 'anon'
    ? { auth: { getUser: mocks.getUser }, rpc: mocks.clientRpc }
    : { rpc: mocks.adminRpc, from: mocks.from },
}));
vi.mock('../_shared/cashfreeLive.ts', () => ({ createCashfreeLive: mocks.create, getCashfreeLiveStatus: mocks.status,
  isCashfreeLiveReleasable: mocks.releasable }));

const id = '11111111-1111-4111-8111-111111111111';
const merchantId = 'LUVIA_' + 'a'.repeat(32);
let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
let order: Record<string, unknown>;

beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => environment[name] },
    serve: (handler: typeof handle) => { handle = handler; } });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service',
    CASHFREE_LIVE_CLIENT_ID: 'client', CASHFREE_LIVE_CLIENT_SECRET: 'secret', CASHFREE_LIVE_ENABLED: 'true' };
  order = { id, status: 'creating_link', reference: 'LUV-EXAMPLE', total_paise: 55025, currency: 'INR',
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(), customer_contact: '+919876543210' };
  mocks.getUser.mockResolvedValue({ data: { user: { id } }, error: null });
  mocks.clientRpc.mockResolvedValue({ data: true, error: null });
  mocks.adminRpc.mockImplementation(async (name: string) => {
    if (name === 'prepare_cashfree_live_checkout') return { data: order, error: null };
    if (name === 'claim_cashfree_live_checkout') return { data: { ...order, cashfree_order_id: merchantId }, error: null };
    if (name === 'settle_provider_live_checkout') return { data: { status: 'paid' }, error: null };
    return { data: null, error: null };
  });
  mocks.create.mockResolvedValue('session_fixture');
  mocks.releasable.mockResolvedValue(false);
  mocks.status.mockResolvedValue({ state: 'PAID', paymentId: '12345', resumable: false });
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: order, error: null }) };
    return query;
  });
});
const request = (action: string) => new Request('https://example.test', {
  method: 'POST', headers: { Authorization: 'fixture' }, body: JSON.stringify({ action, cartId: id, requestKey: id, amount: 1 }),
});

it('claims a server-priced order before contacting the live provider', async () => {
  const response = await handle(request('create'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ paymentSessionId: 'session_fixture', reference: 'LUV-EXAMPLE', amount: 55025, testMode: false });
  expect(mocks.adminRpc).toHaveBeenCalledWith('claim_cashfree_live_checkout', { p_order_id: id });
  expect(mocks.create).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret' }, merchantId, 55025,
    id, '9876543210', `https://luviacreations.com/?checkout=confirmation&checkoutRequest=${id}`, order.expires_at);
  expect(mocks.adminRpc).toHaveBeenCalledWith('register_cashfree_live_session', { p_order_id: id, p_session_id: 'session_fixture' });
});

it('does not create when disabled or after an ambiguous provider claim', async () => {
  environment.CASHFREE_LIVE_ENABLED = 'false';
  expect((await handle(request('create'))).status).toBe(503);
  environment.CASHFREE_LIVE_ENABLED = 'true';
  order.provider_claimed_at = new Date().toISOString();
  expect((await handle(request('create'))).status).toBe(409);
  expect(mocks.create).not.toHaveBeenCalled();
});

it('settles only a provider-verified captured payment, even if creation is disabled', async () => {
  environment.CASHFREE_LIVE_ENABLED = 'false';
  order.cashfree_order_id = merchantId;
  order.status = 'link_created';
  expect(await (await handle(request('status'))).json()).toEqual({ status: 'paid', reference: 'LUV-EXAMPLE', resumable: false, testMode: false });
  expect(mocks.adminRpc).toHaveBeenCalledWith('settle_provider_live_checkout', {
    p_order_id: id, p_provider: 'cashfree', payment_id: '12345', amount_paise: 55025, payment_currency: 'INR',
  });
});

it('does not settle an active order or an unavailable provider', async () => {
  order.cashfree_order_id = merchantId;
  order.status = 'link_created';
  mocks.status.mockResolvedValueOnce({ state: 'ACTIVE', paymentId: null, resumable: true }).mockRejectedValueOnce(new Error('unavailable'));
  expect(await (await handle(request('status'))).json()).toEqual({ status: 'link_created', reference: 'LUV-EXAMPLE', resumable: true, testMode: false });
  expect((await handle(request('status'))).status).toBe(503);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
});

it('does not offer an expired local checkout for resume even if Cashfree is active', async () => {
  order.cashfree_order_id = merchantId;
  order.status = 'link_created';
  order.expires_at = new Date(Date.now() - 1000).toISOString();
  mocks.status.mockResolvedValue({ state: 'ACTIVE', paymentId: null, resumable: true });
  expect(await (await handle(request('status'))).json()).toEqual({
    status: 'link_created', reference: 'LUV-EXAMPLE', resumable: false, testMode: false,
  });
});

it('releases an expired checkout only after Cashfree confirms it closed unpaid', async () => {
  order.cashfree_order_id = merchantId;
  order.status = 'expired';
  order.expires_at = new Date(Date.now() - 11 * 60 * 1000).toISOString();
  mocks.status.mockResolvedValue({ state: 'EXPIRED', paymentId: null, resumable: false });
  expect(await (await handle(request('status'))).json()).toEqual({
    status: 'expired', reference: 'LUV-EXAMPLE', resumable: false, testMode: false });
  expect(mocks.adminRpc).not.toHaveBeenCalledWith('release_cashfree_live_checkout', expect.anything());
  mocks.releasable.mockResolvedValue(true);
  mocks.adminRpc.mockResolvedValue({ data: true, error: null });
  expect(await (await handle(request('status'))).json()).toEqual({
    status: 'cancelled', reference: 'LUV-EXAMPLE', resumable: false, testMode: false });
  expect(mocks.releasable).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret' }, merchantId, 55025, order.expires_at);
  expect(mocks.adminRpc).toHaveBeenCalledWith('release_cashfree_live_checkout', { p_order_id: id });
});

it('restores only the matching cart and refuses an uncertain provider payment', async () => {
  order.status = 'link_created';
  order.cashfree_order_id = merchantId;
  mocks.clientRpc.mockImplementation(async (name: string) => name === 'get_live_checkout_recovery'
    ? { data: { requestKey: id, provider: 'cashfree', cartMatches: true }, error: null }
    : { data: true, error: null });
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { payment_session_id: 'session_fixture' }, error: null }) };
    return query;
  });
  mocks.status.mockResolvedValueOnce({ state: 'ACTIVE', paymentId: null, resumable: false })
    .mockResolvedValueOnce({ state: 'ACTIVE', paymentId: null, resumable: true });
  expect((await handle(request('create'))).status).toBe(409);
  expect(await (await handle(request('create'))).json()).toEqual({
    paymentSessionId: 'session_fixture', reference: 'LUV-EXAMPLE', amount: 55025, testMode: false,
  });
  expect(mocks.create).not.toHaveBeenCalled();
});
