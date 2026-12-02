// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), create: vi.fn(), status: vi.fn(), save: vi.fn(), read: vi.fn() }));
vi.mock('npm:razorpay@2.9.8', () => ({ default: class {} }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }),
}));
vi.mock('../_shared/phonepeTest.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../_shared/phonepeTest.ts')>(),
  createPhonePeTest: mocks.create, getPhonePeTestStatus: mocks.status,
}));
vi.mock('../_shared/gatewaySandboxAttempts.ts', () => ({ saveSandboxAttempt: mocks.save, readSandboxAttempt: mocks.read }));

let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
const id = 'LUVIA_TEST_' + 'a'.repeat(32);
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
  environment = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'test', PHONEPE_TEST_ENABLED: 'true',
    PHONEPE_TEST_CLIENT_ID: 'client', PHONEPE_TEST_CLIENT_SECRET: 'secret', PHONEPE_TEST_CLIENT_VERSION: '1' };
  mocks.getUser.mockResolvedValue({ data: { user: { id: owner, email_confirmed_at: '2026-01-01', is_anonymous: false } }, error: null });
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === 'is_catalogue_admin' ? true : null, error: null }));
  mocks.create.mockResolvedValue('https://mercury-uat.phonepe.com/transact');
  mocks.status.mockResolvedValue('PENDING');
  mocks.read.mockResolvedValue({ webhook_verified: true });
});
function request(action: string) {
  return new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer test' },
    body: JSON.stringify({ action, merchantOrderId: id }) });
}

it('requires a verified admin and explicit sandbox enablement', async () => {
  mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
  expect((await handle(request('create'))).status).toBe(403);
  environment.PHONEPE_TEST_ENABLED = 'false';
  expect((await handle(request('create'))).status).toBe(503);
  mocks.getUser.mockResolvedValueOnce({ data: { user: { is_anonymous: true } }, error: null });
  expect((await handle(request('create'))).status).toBe(401);
  expect(mocks.create).not.toHaveBeenCalled();
});

it('creates and checks sandbox orders without returning credentials', async () => {
  const create = await handle(request('create'));
  expect(await create.json()).toEqual({ redirectUrl: 'https://mercury-uat.phonepe.com/transact', testMode: true });
  expect(mocks.create).toHaveBeenCalledWith({ clientId: 'client', clientSecret: 'secret', clientVersion: '1' }, id);
  const status = await handle(request('status'));
  expect(mocks.save).toHaveBeenCalledWith('phonepe', id, owner);
  expect(mocks.read).toHaveBeenCalledWith('phonepe', id, owner);
  expect(await status.json()).toEqual({ status: 'PENDING', webhookVerified: true, testMode: true });
});

it('does not check an attempt that belongs to another admin', async () => {
  mocks.read.mockResolvedValueOnce(null);
  expect((await handle(request('status'))).status).toBe(404);
  expect(mocks.status).not.toHaveBeenCalled();
});
