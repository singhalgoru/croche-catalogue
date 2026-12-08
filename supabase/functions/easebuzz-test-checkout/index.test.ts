// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ admin: vi.fn(), save: vi.fn(), read: vi.fn(), create: vi.fn(), status: vi.fn() }));
vi.mock('npm:razorpay@2.9.8', () => ({ default: class {} }));
vi.mock('../_shared/adminSandbox.ts', () => ({ requireSandboxAdmin: mocks.admin }));
vi.mock('../_shared/gatewaySandboxAttempts.ts', () => ({ saveSandboxAttempt: mocks.save, readSandboxAttempt: mocks.read }));
vi.mock('../_shared/easebuzz.ts', () => ({ initiateEasebuzzPayment: mocks.create, retrieveEasebuzzTransaction: mocks.status }));

let environment: Record<string, string>;
let handle: (request: Request) => Promise<Response>;
const orderId = 'EB_TEST_' + 'a'.repeat(23);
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
  environment = { SUPABASE_URL: 'https://project.supabase.co', EASEBUZZ_TEST_ENABLED: 'true',
    EASEBUZZ_TEST_MERCHANT_KEY: 'key', EASEBUZZ_TEST_SALT: 'salt' };
  mocks.admin.mockResolvedValue(owner);
  mocks.save.mockResolvedValue(undefined);
  mocks.read.mockResolvedValue({ webhook_verified: false });
  mocks.create.mockResolvedValue({ accessKey: 'sandbox-access' });
  mocks.status.mockResolvedValue({ status: 'success', amount: 10, success: true, easebuzzId: 'payment' });
});
function request(action: string) {
  return new Request('https://example.test', { method: 'POST',
    body: JSON.stringify({ action, orderId }) });
}

it('requires admin access and an enabled sandbox before creating a test', async () => {
  mocks.admin.mockResolvedValueOnce(new Response('Denied', { status: 403 }));
  expect((await handle(request('create'))).status).toBe(403);
  environment.EASEBUZZ_TEST_ENABLED = 'false';
  expect((await handle(request('create'))).status).toBe(503);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('records a sandbox attempt and uses a server callback', async () => {
  const response = await handle(request('create'));
  expect(await response.json()).toEqual({ accessKey: 'sandbox-access', txnid: 'EB' + 'a'.repeat(23), testMode: true });
  expect(mocks.save).toHaveBeenCalledWith('easebuzz', orderId, owner);
  expect(mocks.create).toHaveBeenCalledWith({ merchantKey: 'key', salt: 'salt', environment: 'test' },
    expect.objectContaining({ txnid: 'EB' + 'a'.repeat(23), amount: 10,
      surl: 'https://project.supabase.co/functions/v1/easebuzz-test-return',
      furl: 'https://project.supabase.co/functions/v1/easebuzz-test-return' }));
});

it('checks only the current admin attempt and rejects mismatched amounts', async () => {
  mocks.read.mockResolvedValueOnce(null);
  expect((await handle(request('status'))).status).toBe(404);
  expect(mocks.status).not.toHaveBeenCalled();
  expect(await (await handle(request('status'))).json()).toEqual({
    status: 'success', success: true, easebuzzId: 'payment', webhookVerified: false, testMode: true,
  });
  mocks.status.mockResolvedValueOnce({ status: 'success', amount: 11, success: true, easebuzzId: 'payment' });
  expect((await handle(request('status'))).status).toBe(503);
});
