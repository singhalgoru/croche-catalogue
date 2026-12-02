// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), create: vi.fn(), status: vi.fn(), save: vi.fn(), read: vi.fn() }));
vi.mock('npm:razorpay@2.9.8', () => ({ default: class {} }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }),
}));
vi.mock('../_shared/cashfreeTest.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../_shared/cashfreeTest.ts')>(),
  createCashfreeTest: mocks.create, getCashfreeTestStatus: mocks.status,
}));
vi.mock('../_shared/gatewaySandboxAttempts.ts', () => ({ saveSandboxAttempt: mocks.save, readSandboxAttempt: mocks.read }));

let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
const id = 'CF_TEST_' + 'a'.repeat(32);
const owner = '00000000-0000-4000-8000-000000000001';
beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => environment[name] },
    serve: (handler: typeof handle) => { handle = handler; },
  });
  await import('./index');
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.clearAllMocks();
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'test', CASHFREE_TEST_ENABLED: 'true',
    CASHFREE_TEST_CLIENT_ID: 'client', CASHFREE_TEST_CLIENT_SECRET: 'secret' };
  mocks.getUser.mockResolvedValue({ data: { user: { id: owner, email_confirmed_at: '2026-01-01', is_anonymous: false } }, error: null });
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'is_catalogue_admin' ? true : null, error: null }));
  mocks.create.mockResolvedValue('session_test_123');
  mocks.status.mockResolvedValue('ACTIVE');
  mocks.read.mockResolvedValue({ webhook_verified: false });
});
function request(action: string) {
  return new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer test' },
    body: JSON.stringify({ action, orderId: id }) });
}

it('requires a verified admin and explicit sandbox enablement', async () => {
  mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
  expect((await handle(request('create'))).status).toBe(403);
  environment.CASHFREE_TEST_ENABLED = 'false';
  expect((await handle(request('create'))).status).toBe(503);
  mocks.getUser.mockResolvedValueOnce({ data: { user: { is_anonymous: true } }, error: null });
  expect((await handle(request('create'))).status).toBe(401);
  expect(mocks.create).not.toHaveBeenCalled();
});

it('creates and checks sandbox orders without returning credentials', async () => {
  const create = await handle(request('create'));
  expect(await create.json()).toEqual({ paymentSessionId: 'session_test_123', testMode: true });
  expect(mocks.create).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret' }, id);
  expect(mocks.save).toHaveBeenCalledWith('cashfree', id, owner);
  expect(await (await handle(request('status'))).json()).toEqual({ status: 'ACTIVE', webhookVerified: false, testMode: true });
});

it('does not check an attempt that belongs to another admin', async () => {
  mocks.read.mockResolvedValueOnce(null);
  expect((await handle(request('status'))).status).toBe(404);
  expect(mocks.status).not.toHaveBeenCalled();
});
