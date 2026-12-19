// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), clientRpc: vi.fn(), adminRpc: vi.fn(), from: vi.fn(),
  create: vi.fn(), status: vi.fn() }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (_url: string, key: string) => key === 'anon'
    ? { auth: { getUser: mocks.getUser }, rpc: mocks.clientRpc }
    : { rpc: mocks.adminRpc, from: mocks.from },
}));
vi.mock('../_shared/easebuzz.ts', () => ({
  initiateEasebuzzPayment: mocks.create, retrieveEasebuzzTransaction: mocks.status,
}));

const id = '11111111-1111-4111-8111-111111111111';
const txnid = 'EB' + 'a'.repeat(23);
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
  environment = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service', EASEBUZZ_LIVE_MERCHANT_KEY: 'key', EASEBUZZ_LIVE_SALT: 'salt',
    EASEBUZZ_LIVE_ENABLED: 'true' };
  order = { id, status: 'creating_link', reference: 'LUV-EXAMPLE', total_paise: 55025, currency: 'INR',
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    customer_name: 'Buyer', customer_email: 'buyer@example.test', customer_contact: '+919876543210' };
  mocks.getUser.mockResolvedValue({ data: { user: { id } }, error: null });
  mocks.clientRpc.mockResolvedValue({ data: true, error: null });
  mocks.adminRpc.mockImplementation(async (name: string) => {
    if (name === 'prepare_easebuzz_live_checkout') return { data: order, error: null };
    if (name === 'claim_easebuzz_live_checkout') return { data: { ...order, easebuzz_txnid: txnid }, error: null };
    if (name === 'settle_provider_live_checkout') return { data: { status: 'paid' }, error: null };
    return { data: null, error: null };
  });
  mocks.create.mockResolvedValue({ accessKey: 'access' });
  mocks.status.mockResolvedValue({ status: 'success', easebuzzId: 'EASE123', amount: 550.25, success: true });
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: order, error: null }) };
    return query;
  });
});
const previousId = '22222222-2222-4222-8222-222222222222';
const request = (action: string, extra: Record<string, string> = {}) => new Request('https://example.test', {
  method: 'POST', headers: { Authorization: 'fixture' }, body: JSON.stringify({ action, cartId: id, requestKey: id, amount: 1, ...extra }),
});

it('claims a server-priced order before initiating live checkout', async () => {
  expect(await (await handle(request('create'))).json()).toEqual({
    accessKey: 'access', reference: 'LUV-EXAMPLE', amount: 55025, testMode: false,
  });
  expect(mocks.adminRpc).toHaveBeenCalledWith('claim_easebuzz_live_checkout', { p_order_id: id });
  expect(mocks.create).toHaveBeenCalledWith({ merchantKey: 'key', salt: 'salt', environment: 'prod' }, {
    txnid, amount: 550.25, productinfo: 'Luvia order LUV-EXAMPLE', firstname: 'Buyer',
    email: 'buyer@example.test', phone: '9876543210', surl: 'https://project.supabase.co/functions/v1/easebuzz-live-return',
    furl: 'https://project.supabase.co/functions/v1/easebuzz-live-return',
  });
  expect(mocks.adminRpc).toHaveBeenCalledWith('register_easebuzz_live_checkout', { p_order_id: id });
});

it('does not initiate when disabled or after a provider claim', async () => {
  environment.EASEBUZZ_LIVE_ENABLED = 'false';
  expect((await handle(request('create'))).status).toBe(503);
  environment.EASEBUZZ_LIVE_ENABLED = 'true';
  order.provider_claimed_at = new Date().toISOString();
  expect((await handle(request('create'))).status).toBe(409);
  expect(mocks.create).not.toHaveBeenCalled();
});

it('does not initiate a checkout with an invalid expiry', async () => {
  order.expires_at = 'invalid';
  expect((await handle(request('create'))).status).toBe(409);
  expect(mocks.adminRpc).not.toHaveBeenCalledWith('claim_easebuzz_live_checkout', expect.anything());
  expect(mocks.create).not.toHaveBeenCalled();
});

it('settles only a provider-verified payment even when creation is disabled', async () => {
  environment.EASEBUZZ_LIVE_ENABLED = 'false';
  order.easebuzz_txnid = txnid;
  order.status = 'link_created';
  expect(await (await handle(request('status'))).json()).toEqual({ status: 'paid', reference: 'LUV-EXAMPLE', testMode: false });
  expect(mocks.adminRpc).toHaveBeenCalledWith('settle_provider_live_checkout', {
    p_order_id: id, p_provider: 'easebuzz', payment_id: 'EASE123', amount_paise: 55025, payment_currency: 'INR',
  });
});

it('does not settle a pending or mismatched provider transaction', async () => {
  order.easebuzz_txnid = txnid;
  order.status = 'link_created';
  mocks.status.mockResolvedValueOnce({ status: 'pending', easebuzzId: null, amount: 550.25, success: false })
    .mockResolvedValueOnce({ status: 'success', easebuzzId: 'EASE123', amount: 1, success: true });
  expect(await (await handle(request('status'))).json()).toEqual({ status: 'link_created', reference: 'LUV-EXAMPLE', testMode: false, resumable: false });
  expect((await handle(request('status'))).status).toBe(503);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
});

it.each(['userCancelled', 'bounced', 'BOUNCED'])('permits replacement for %s with a matching cart', async status => {
  environment.EASEBUZZ_LIVE_RETRY_ENABLED = 'true';
  mocks.clientRpc.mockImplementation(async (name: string) => name === 'get_live_checkout_recovery'
    ? { data: { requestKey: previousId, provider: 'easebuzz', cartMatches: true }, error: null }
    : { data: true, error: null });
  const previous = { ...order, status: 'link_created', easebuzz_txnid: txnid };
  mocks.from.mockImplementation(() => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: previous, error: null }) };
    return query;
  });
  mocks.adminRpc.mockImplementation(async (name: string) => {
    if (name === 'replace_cancelled_easebuzz_checkout') return { data: order, error: null };
    if (name === 'claim_easebuzz_live_checkout') return { data: { ...order, easebuzz_txnid: txnid }, error: null };
    return { data: null, error: null };
  });
  mocks.status.mockResolvedValue({ status, easebuzzId: 'EASE123', amount: 550.25, success: false });
  expect((await handle(request('create', { previousRequestKey: previousId }))).status).toBe(200);
  expect(mocks.adminRpc).toHaveBeenCalledWith('replace_cancelled_easebuzz_checkout', {
    target_cart_id: id, owner_id: id, previous_request_id: previousId, request_id: id, expected_txnid: txnid,
  });
  expect(mocks.create).toHaveBeenCalledOnce();
});

it.each(['preInitiated', 'initiated', 'pending', 'success', 'failure', 'dropped', 'unknown'])('blocks replacement for provider status %s', async status => {
  environment.EASEBUZZ_LIVE_RETRY_ENABLED = 'true';
  mocks.clientRpc.mockImplementation(async (name: string) => name === 'get_live_checkout_recovery'
    ? { data: { requestKey: previousId, provider: 'easebuzz', cartMatches: true }, error: null }
    : { data: true, error: null });
  order.status = 'link_created';
  order.easebuzz_txnid = txnid;
  mocks.status.mockResolvedValue({ status, easebuzzId: null, amount: 550.25, success: status === 'success' });
  expect((await handle(request('create', { previousRequestKey: previousId }))).status).toBe(409);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.adminRpc).not.toHaveBeenCalled();
});

it.each(['userCancelled', 'bounced'])('does not expose %s retry when the feature gate is off', async status => {
  order.status = 'link_created';
  order.easebuzz_txnid = txnid;
  mocks.status.mockResolvedValue({ status, easebuzzId: 'EASE123', amount: 550.25, success: false });
  const result = await (await handle(request('status'))).json();
  expect(result.resumable).toBe(false);
  expect((await handle(request('create', { previousRequestKey: previousId }))).status).toBe(503);
  expect(mocks.create).not.toHaveBeenCalled();
});

it.each(['userCancelled', 'bounced'])('reports %s resumable only while the order is open and the retry gate is enabled', async status => {
  environment.EASEBUZZ_LIVE_RETRY_ENABLED = 'true';
  order.status = 'link_created';
  order.easebuzz_txnid = txnid;
  mocks.status.mockResolvedValue({ status, easebuzzId: 'EASE123', amount: 550.25, success: false });
  expect((await (await handle(request('status'))).json()).resumable).toBe(true);
  mocks.status.mockResolvedValue({ status, easebuzzId: null, amount: 550.25, success: true });
  expect((await (await handle(request('status'))).json()).resumable).toBe(false);
  mocks.status.mockResolvedValue({ status, easebuzzId: null, amount: 550.25, success: false });
  order.expires_at = 'invalid';
  expect((await (await handle(request('status'))).json()).resumable).toBe(false);
});

it('blocks replacement when the recovered cart does not match', async () => {
  environment.EASEBUZZ_LIVE_RETRY_ENABLED = 'true';
  mocks.clientRpc.mockImplementation(async (name: string) => name === 'get_live_checkout_recovery'
    ? { data: { requestKey: previousId, provider: 'easebuzz', cartMatches: false }, error: null }
    : { data: true, error: null });
  expect((await handle(request('create', { previousRequestKey: previousId }))).status).toBe(409);
  expect(mocks.status).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('rechecks a bounced transaction before creating its replacement', async () => {
  environment.EASEBUZZ_LIVE_RETRY_ENABLED = 'true';
  mocks.clientRpc.mockImplementation(async (name: string) => name === 'get_live_checkout_recovery'
    ? { data: { requestKey: previousId, provider: 'easebuzz', cartMatches: true }, error: null }
    : { data: true, error: null });
  order.status = 'link_created';
  order.easebuzz_txnid = txnid;
  mocks.status.mockResolvedValueOnce({ status: 'bounced', easebuzzId: null, amount: 550.25, success: false })
    .mockResolvedValueOnce({ status: 'pending', easebuzzId: null, amount: 550.25, success: false });
  expect((await (await handle(request('status'))).json()).resumable).toBe(true);
  expect((await handle(request('create', { previousRequestKey: previousId }))).status).toBe(409);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('blocks a bounced replacement when the provider amount does not match', async () => {
  environment.EASEBUZZ_LIVE_RETRY_ENABLED = 'true';
  mocks.clientRpc.mockImplementation(async (name: string) => name === 'get_live_checkout_recovery'
    ? { data: { requestKey: previousId, provider: 'easebuzz', cartMatches: true }, error: null }
    : { data: true, error: null });
  order.status = 'link_created';
  order.easebuzz_txnid = txnid;
  mocks.status.mockResolvedValue({ status: 'bounced', easebuzzId: null, amount: 1, success: false });
  expect((await handle(request('status'))).status).toBe(503);
  expect((await handle(request('create', { previousRequestKey: previousId }))).status).toBe(409);
  expect(mocks.adminRpc).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});
